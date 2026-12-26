import { StrKey } from "@stellar/stellar-sdk";
import {
  createPublicClient,
  createWalletClient,
  erc20Abi,
  type Hex,
  http,
  pad,
  parseAbi,
  toHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arcTestnet } from "viem/chains";
import { ContractRefusal, fromUsd, read, write } from "./chain";

/**
 * Moves test USDC from the Arc test blockchain into a plan on Stellar, using
 * Circle's CCTP: the dollars are destroyed on Arc, Circle signs a statement
 * that it saw that, and the same amount is created on Stellar.
 */

const STELLAR_DOMAIN = 27;
const ARC_DOMAIN = 26;
const ARC_USDC = "0x3600000000000000000000000000000000000000";
const TOKEN_MESSENGER = "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA";
/** Circle's contract on Stellar that passes arriving dollars on. */
const FORWARDER = "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ";
const CIRCLE_API = "https://iris-api-sandbox.circle.com";
/** Wait until the burn can't be undone. Circle charges nothing for this. */
const FINALIZED = 2000;

const messengerAbi = parseAbi([
  "function depositForBurnWithHook(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold, bytes hookData)",
]);

export const arcTx = (hash: string) => `${arcTestnet.blockExplorers.default.url}/tx/${hash}`;

const RPC = "https://rpc.testnet.arc.io";
const chain = createPublicClient({ chain: arcTestnet, transport: http(RPC) });

export type ArcRole = "SPONSOR" | "AGENT";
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
    chain.readContract({ ...token, functionName: "allowance", args: [sponsor, agent] }),
    chain.readContract({ ...token, functionName: "balanceOf", args: [sponsor] }),
  ]);
  return fromArc(allowed < held ? allowed : held);
}

export const approve = (role: ArcRole, spender: Hex, amount: bigint) =>
  call(role, { address: ARC_USDC, abi: erc20Abi, functionName: "approve", args: [spender, amount] });

/** Sends one transaction and waits until Arc has accepted it. */
async function call(role: ArcRole, request: Record<string, unknown>): Promise<Hex> {
  const wallet = arcWallet(role);
  const hash = await wallet.writeContract(request as Parameters<typeof wallet.writeContract>[0]);
  const receipt = await chain.waitForTransactionReceipt({ hash, timeout: 30_000 });
  if (receipt.status !== "success") throw new Error(`Arc transaction failed: ${hash}`);
  return hash;
}

const contractBytes = (address: string): Hex =>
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

/**
 * The agent takes `dollars` from the sponsor's allowance on Arc and sends them
 * to a plan's deposit address on Stellar. One transfer at a time, because an
 * account's transactions are numbered in order.
 */
export function sendToPlan(dollars: number, depositAddress: string): Promise<Hex> {
  const turn = busy.then(async () => {
    const amount = toArc(dollars);
    const [sponsor, agent] = [arcWallet("SPONSOR").account, arcWallet("AGENT").account];
    const token = { address: ARC_USDC, abi: erc20Abi } as const;
    await call("AGENT", {
      ...token,
      functionName: "transferFrom",
      args: [sponsor.address, agent.address, amount],
    });
    const allowed = await chain.readContract({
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
        hookData(depositAddress),
      ],
    });
  });
  busy = turn.catch(() => {});
  return turn;
}

/** Circle's signed statement about a burn, or null while it isn't ready. */
async function attestation(burn: string) {
  const response = await fetch(`${CIRCLE_API}/v2/messages/${ARC_DOMAIN}?transactionHash=${burn}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Circle answered ${response.status}`);
  const { messages } = (await response.json()) as {
    messages: { status: string; message: string; attestation: string }[];
  };
  const [found] = messages;
  if (found?.status !== "complete") return null;
  const bytes = (hex: string) => Buffer.from(hex.slice(2), "hex");
  return { message: bytes(found.message), attestation: bytes(found.attestation) };
}

/**
 * Finishes a transfer if Circle has signed it: creates the dollars on Stellar
 * and credits the plan. Returns null while there is nothing to do yet. Anyone
 * could do this step, so it may already be done.
 */
export async function receive(
  planId: number,
  burn: string,
): Promise<{ dollars: number; hash: string } | null> {
  const signed = await attestation(burn);
  if (!signed) return null;
  const forwarded = await write("agent", "mint_and_forward", signed, {
    contractId: FORWARDER,
  }).then(
    () => null,
    (error: Error) => error,
  );
  try {
    const { value, hash } = await write<bigint>("agent", "collect", { id: planId });
    return { dollars: fromUsd(value), hash };
  } catch (error) {
    // Nothing arrived, so the reason is whatever stopped the forwarder.
    const nothing = error instanceof ContractRefusal && error.code === "NothingToCollect";
    throw nothing && forwarded ? forwarded : error;
  }
}

export const depositAddress = (planId: number) =>
  read<string>("deposit_address", { id: planId });
