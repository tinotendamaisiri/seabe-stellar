import { StrKey } from "@stellar/stellar-sdk";
import {
  createPublicClient,
  createWalletClient,
  erc20Abi,
  type Hex,
  hexToString,
  http,
  pad,
  parseAbi,
  stringToHex,
  toHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arcTestnet } from "viem/chains";
import deployment from "../deployment.json";
import { abi as deskAbi } from "../desk.json";
import { ContractRefusal, fromUsd, read, write } from "./chain";

/**
 * Moves test USDC between the Arc test blockchain and a pot on Stellar, using
 * Circle's CCTP: the dollars are destroyed on one side, Circle signs a
 * statement that it saw that, and the same amount is created on the other.
 */

const STELLAR_DOMAIN = 27;
const ARC_DOMAIN = 26;
export const ARC_USDC = "0x3600000000000000000000000000000000000000";
export const TOKEN_MESSENGER = "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA";
/** Circle's contract on Stellar that passes arriving dollars on. */
export const FORWARDER = "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ";
const CIRCLE_API = "https://iris-api-sandbox.circle.com";
/** Wait until the burn can't be undone. Circle charges nothing for this. */
const FINALIZED = 2000;

const messengerAbi = parseAbi([
  "function depositForBurnWithHook(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold, bytes hookData)",
]);

export const arcTx = (hash: string) => `${arcTestnet.blockExplorers.default.url}/tx/${hash}`;

const RPC = "https://rpc.testnet.arc.io";
export const arcChain = createPublicClient({ chain: arcTestnet, transport: http(RPC) });

export type ArcRole = "SPONSOR" | "AGENT" | "BROKER";
export function arcWallet(role: ArcRole) {
  const key = process.env[`${role}_ARC_KEY`] as Hex | undefined;
  if (!key) throw new Error(`${role}_ARC_KEY is not set`);
  return createWalletClient({ account: privateKeyToAccount(key), chain: arcTestnet, transport: http(RPC) });
}

/** USDC has 6 decimals on Arc and 7 on Stellar. */
export const toArc = (dollars: number) => BigInt(Math.round(dollars * 1e6));
export const fromArc = (units: bigint) => Number(units) / 1e6;

/** The sponsor's money that the agent may still move, set by the sponsor on Arc. */
export async function agentAllowance(): Promise<number> {
  const token = { address: ARC_USDC, abi: erc20Abi } as const;
  const sponsor = arcWallet("SPONSOR").account.address;
  const agent = arcWallet("AGENT").account.address;
  const [allowed, held] = await Promise.all([
    arcChain.readContract({ ...token, functionName: "allowance", args: [sponsor, agent] }),
    arcChain.readContract({ ...token, functionName: "balanceOf", args: [sponsor] }),
  ]);
  return fromArc(allowed < held ? allowed : held);
}

export const approve = (role: ArcRole, spender: Hex, amount: bigint) =>
  call(role, { address: ARC_USDC, abi: erc20Abi, functionName: "approve", args: [spender, amount] });

/** Sends one transaction and waits until Arc has accepted it. */
export async function call(role: ArcRole, request: Record<string, unknown>): Promise<Hex> {
  const wallet = arcWallet(role);
  const hash = await wallet.writeContract(request as Parameters<typeof wallet.writeContract>[0]);
  const receipt = await arcChain.waitForTransactionReceipt({ hash, timeout: 30_000 });
  if (receipt.status !== "success") throw new Error(`Arc transaction failed: ${hash}`);
  return hash;
}

export const contractBytes = (address: string): Hex =>
  pad(toHex(StrKey.decodeContract(address)), { size: 32 });

/** Tells Circle's forwarder which Stellar address to pay. */
export function hookData(recipient: string): Hex {
  if (!StrKey.isValidContract(recipient)) throw new Error(`Not a deposit address: ${recipient}`);
  const address = Buffer.from(recipient, "utf8");
  const header = Buffer.alloc(32); // 24 zero bytes, version 0, then the length
  header.writeUInt32BE(address.length, 28);
  return toHex(Buffer.concat([header, address]));
}

let busy: Promise<unknown> = Promise.resolve();

/** One at a time, because an account's transactions are numbered in order. */
function inArcTurn<T>(run: () => Promise<T>): Promise<T> {
  const turn = busy.then(run);
  busy = turn.catch(() => {});
  return turn;
}

/**
 * The agent takes `dollars` from the sponsor's allowance on Arc and sends them
 * to a contract on Stellar: a pot's deposit address or a payment channel.
 */
export function sendToStellar(dollars: number, address: string): Promise<Hex> {
  return inArcTurn(async () => {
    const amount = toArc(dollars);
    const [sponsor, agent] = [arcWallet("SPONSOR").account, arcWallet("AGENT").account];
    const token = { address: ARC_USDC, abi: erc20Abi } as const;
    await call("AGENT", {
      ...token,
      functionName: "transferFrom",
      args: [sponsor.address, agent.address, amount],
    });
    const allowed = await arcChain.readContract({
      ...token,
      functionName: "allowance",
      args: [agent.address, TOKEN_MESSENGER],
    });
    if (allowed < amount) await approve("AGENT", TOKEN_MESSENGER, toArc(1_000_000));
    // If the first two forwarder fields were wrong, the money would be lost.
    const forwarder = contractBytes(FORWARDER);
    return call("AGENT", {
      address: TOKEN_MESSENGER,
      abi: messengerAbi,
      functionName: "depositForBurnWithHook",
      args: [
        amount,
        STELLAR_DOMAIN,
        forwarder,
        ARC_USDC,
        forwarder,
        500n,
        FINALIZED,
        hookData(address),
      ],
    });
  });
}

/** The dollars a message carries: 148 bytes of header, then the burn's third field. */
const amountIn = (message: Hex) => {
  const at = 2 + (148 + 4 + 32 + 32) * 2;
  return fromArc(BigInt(`0x${message.slice(at, at + 64)}`));
};

/** Circle's signed statement about a burn, or null while it isn't ready. */
async function attestation(domain: number, burn: string) {
  const response = await fetch(`${CIRCLE_API}/v2/messages/${domain}?transactionHash=${burn}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Circle answered ${response.status}`);
  const { messages } = (await response.json()) as {
    messages: { status: string; message: Hex; attestation: Hex }[];
  };
  const [found] = messages;
  if (found?.status !== "complete") return null;
  return { message: found.message, attestation: found.attestation };
}

/**
 * Finishes a transfer if Circle has signed it: creates the dollars on Stellar
 * and, if they are for a plan, credits it. Returns null while there is nothing
 * to do yet. Anyone could do this step, so it may already be done.
 */
export async function receive(
  burn: string,
  planId: number | null,
): Promise<{ dollars: number; hash: string } | null> {
  const signed = await attestation(ARC_DOMAIN, burn);
  if (!signed) return null;
  const bytes = (hex: Hex) => Buffer.from(hex.slice(2), "hex");
  const forwarded = await write(
    "agent",
    "mint_and_forward",
    { message: bytes(signed.message), attestation: bytes(signed.attestation) },
    { contractId: FORWARDER },
  ).then(
    ({ hash }) => ({ hash }),
    (error: Error) => error,
  );
  if (planId === null) {
    if (forwarded instanceof Error) throw forwarded;
    return { dollars: amountIn(signed.message), hash: forwarded.hash };
  }
  try {
    const { value, hash } = await write<bigint>("agent", "collect", { id: planId });
    return { dollars: fromUsd(value), hash };
  } catch (error) {
    // Nothing arrived, so the reason is whatever stopped the forwarder.
    const nothing = error instanceof ContractRefusal && error.code === "NothingToCollect";
    throw nothing && forwarded instanceof Error ? forwarded : error;
  }
}

export const depositAddress = (planId: number) =>
  read<string>("deposit_address", { id: planId });

// ---- The desk on Arc, which sells the shares ----

const desk = { address: deployment.desk as Hex, abi: deskAbi } as const;
const tickerBytes = (ticker: string) => stringToHex(ticker, { size: 32 });
const look = <T>(functionName: string, args: unknown[]) =>
  arcChain.readContract({ ...desk, functionName, args }) as Promise<T>;

export type DeskListing = { price: bigint; held: bigint; issued: bigint; updatedAt: bigint };

/** Prices here have 6 decimals, like the dollars on Arc. */
export async function deskListing(ticker: string): Promise<DeskListing> {
  const [price, held, issued, updatedAt] = await look<bigint[]>("listings", [tickerBytes(ticker)]);
  return { price, held, issued, updatedAt };
}

export const reportToDesk = (ticker: string, price: bigint, held: bigint) =>
  call("BROKER", { ...desk, functionName: "reportHoldings", args: [tickerBytes(ticker), price, held] });

const tickerText = (bytes: Hex) => hexToString(bytes, { size: 32 });

export async function deskHoldings(member: string) {
  const [which, units] = await look<[Hex[], bigint[]]>("portfolio", [member]);
  return which.map((ticker, i) => ({ ticker: tickerText(ticker), units: units[i] }));
}

export const deskCompanies = async () => (await look<Hex[]>("companies", [])).map(tickerText);

/**
 * Delivers an order to the desk if Circle has signed the transfer. No shares
 * means the desk couldn't fill it and sent the dollars back in `hash`. Returns
 * null while there is nothing to do yet.
 */
export async function settle(
  burn: string,
  receipt: Buffer,
): Promise<{ dollars: number; shares: bigint; hash: Hex | null } | null> {
  const outcome = async () => {
    const [amount, shares] = await look<bigint[]>("outcomes", [toHex(receipt)]);
    return amount === 0n ? null : { dollars: fromArc(amount), shares };
  };
  const signed = await attestation(STELLAR_DOMAIN, burn);
  if (!signed) return null;
  // Anyone can deliver a signed transfer, so it may already be done.
  const done = await outcome();
  if (done) return { ...done, hash: null };
  const hash = await inArcTurn(() =>
    call("AGENT", {
      ...desk,
      functionName: "settle",
      args: [signed.message, signed.attestation],
    }),
  );
  const now = await outcome();
  if (!now) throw new Error(`The desk has no record of ${hash}`);
  return { ...now, hash };
}
