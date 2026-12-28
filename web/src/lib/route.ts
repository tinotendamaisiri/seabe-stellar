import { Address as Account, nativeToScVal } from "@stellar/stellar-sdk";
import { type Abi, type Address, BaseError, ContractFunctionRevertedError, erc20Abi, formatEther, type Hex, parseAbi, slice } from "viem";
import deployment from "../deployment.json";
import route from "../route.json";
import { write } from "./chain";
import { type ChainId, CHAINS, FORWARDER, type WayId, WAYS_FROM } from "./chains";
import { evmAgent, feesOn, known, reader, relayer, sender } from "./evm";
import { coinPrice } from "./market";
import { server } from "./network";
import { fromUnits, type Signed, signMove, type Terms, toUnits } from "./terms";

/**
 * Brings a worker's dollars from another chain to their own account on Stellar.
 * Seabe's contract there holds what the worker signed against every move, and
 * hands the dollars to Circle, LayerZero or Axelar, whichever the agent picked.
 */
const abi = route.abi as Abi;
type Contract = { address: Address; since: number };
const contracts = route.contracts as Partial<Record<ChainId, Contract>>;
const PERMIT = parseAbi([
  "function permit(address,address,uint256,uint256,uint8,bytes32,bytes32)",
  "function nonces(address) view returns (uint256)",
]);

export function placeOf(id: ChainId) {
  const address = contracts[id]?.address;
  if (!address) throw new Error(`Seabe has no contract on ${id} yet. Run scripts/route.ts ${id}.`);
  return { chainId: CHAINS[id].chainId, route: address };
}

const ask = <T>(id: ChainId, functionName: string, args: unknown[]): Promise<T> =>
  reader(id).readContract({ address: placeOf(id).route, abi, functionName, args }) as Promise<T>;

export const dollarsOn = async (id: ChainId, owner: Address): Promise<number> =>
  fromUnits(
    await reader(id).readContract({ address: CHAINS[id].usdc, abi: erc20Abi, functionName: "balanceOf", args: [owner] }),
  );

type Known = { agent: Address; dailyMax: bigint; day: number; moved: bigint; version: number; account: string };
export const rulesOn = (id: ChainId, worker: Address) => ask<Known>(id, "rulesOf", [worker]);

/** The relayer numbers its transactions in order, so within one process they go out one by one. */
let line: Promise<unknown> = Promise.resolve();
const inLine = <T>(run: () => Promise<T>): Promise<T> => {
  const mine = line.then(run, run);
  line = mine.catch(() => {});
  return mine;
};
const next = new Map<number, number>();

type Call = { address: Address; abi: Abi; functionName: string; args: unknown[]; gas?: bigint };

/** Another server of ours can take the same number at the same moment. */
const CLASH = /nonce|underpriced|already known/i;

/** Sends one call and pays for it. The relayer has no say in what it does. */
export async function pay(id: ChainId, call: Call): Promise<Hex> {
  const account = relayer();
  const { chainId } = CHAINS[id];
  const gas = call.gas ?? ((await reader(id).estimateContractGas({ ...call, account })) * 13n) / 10n;
  const sendOnce = async () => {
    const waiting = await reader(id).getTransactionCount({ address: account.address, blockTag: "pending" });
    const nonce = Math.max(waiting, next.get(chainId) ?? 0);
    try {
      const hash = await sender(id, account).writeContract({ ...call, ...feesOn(id), gas, nonce, chain: known[id], account });
      next.set(chainId, nonce + 1);
      return hash;
    } catch (error) {
      next.delete(chainId);
      throw error;
    }
  };
  return inLine(async () => {
    for (let tries = 1; ; tries++) {
      try {
        return await sendOnce();
      } catch (error) {
        if (tries === 4 || !CLASH.test(String((error as BaseError).details ?? error))) throw error;
        await new Promise((r) => setTimeout(r, 2000 * tries * Math.random()));
      }
    }
  });
}

export const settled = (id: ChainId, hash: Hex) =>
  reader(id).waitForTransactionReceipt({ hash, timeout: 180_000 });

/** Puts the worker's rules on that chain, unless they are there. */
export async function enforce(id: ChainId, worker: Address, { rules, allowance }: Signed): Promise<Hex | null> {
  const { route: spender } = placeOf(id);
  const [current, allowed] = await Promise.all([
    rulesOn(id, worker),
    reader(id).readContract({ address: CHAINS[id].usdc, abi: erc20Abi, functionName: "allowance", args: [worker, spender] }),
  ]);
  const agent = evmAgent(rules.account).address;
  const sent: Hex[] = [];
  let hash: Hex | null = null;
  if (current.version < rules.version) {
    const args = [worker, agent, BigInt(rules.dailyMax), rules.account, rules.signature];
    sent.push((hash = await pay(id, { address: spender, abi, functionName: "setRules", args })));
  }
  if (allowed === 0n) {
    const { value, deadline, v, r, s } = allowance;
    const args = [worker, spender, BigInt(value), BigInt(deadline), v, r, s];
    sent.push(await pay(id, { address: CHAINS[id].usdc, abi: PERMIT as Abi, functionName: "permit", args }));
  }
  for (const receipt of await Promise.all(sent.map((one) => settled(id, one)))) {
    if (receipt.status !== "success") throw new Error(`${id}: ${receipt.transactionHash} failed`);
  }
  return hash;
}

/** The chains where Seabe has a contract. */
export const open = Object.keys(contracts) as ChainId[];

/** What a worker's device needs to know before it signs their rules for each chain. */
export const termsFor = async (account: string, worker: Address): Promise<Terms> => ({
  agent: evmAgent(account).address,
  next: Object.fromEntries(
    await Promise.all(
      open.map(async (id) => {
        const [{ version }, nonce] = await Promise.all([
          rulesOn(id, worker),
          reader(id).readContract({ address: CHAINS[id].usdc, abi: PERMIT, functionName: "nonces", args: [worker] }),
        ]);
        return [id, { version: version + 1, nonce: String(nonce) }];
      }),
    ),
  ),
});

/** Gas for a move that the contract will refuse, which can't be worked out beforehand. */
const REFUSED_GAS = 200_000n;

/** `cost` is what the sending chain charged, in dollars. Seabe pays that. */
export type Attempt = { hash: Hex; cost?: number; refused?: { asked: number; left: number } };

/**
 * The agent moves dollars for a decision. If the worker's rules forbid it, it is
 * handed in all the same, so that the refusal is on the public record.
 */
export async function moveFor(
  { id, way }: { id: ChainId; way: WayId },
  worker: Address,
  account: string,
  dollars: number,
  decision: Hex,
): Promise<Attempt> {
  const place = placeOf(id);
  const amount = toUnits(dollars);
  const number = WAYS_FROM[id].indexOf(way);
  const signature = await signMove(evmAgent(account), place, { worker, amount, decision, way: number });
  const args = [worker, amount, decision, number, signature];
  const call: Call = { address: place.route, abi, functionName: "move", args };
  for (let tries = 1; ; tries++) {
    try {
      const hash = await pay(id, call);
      const { status, gasUsed, effectiveGasPrice } = await settled(id, hash);
      if (status !== "success") throw new Error(`${id}: ${hash} failed`);
      // On Arc the network itself is paid in dollars.
      const coin = id === "arc" ? 1 : await coinPrice("ETH").catch(() => undefined);
      return { hash, ...(coin && { cost: Number(formatEther(gasUsed * effectiveGasPrice)) * coin }) };
    } catch (error) {
      const reverted = error instanceof BaseError && error.walk((e) => e instanceof ContractFunctionRevertedError);
      const { data, reason = "" } = (reverted || {}) as Partial<ContractFunctionRevertedError>;
      if (data?.errorName === "OverLimit") {
        const [asked, left] = data.args as [bigint, bigint];
        const hash = await pay(id, { ...call, gas: REFUSED_GAS });
        await settled(id, hash);
        return { hash, refused: { asked: fromUnits(asked), left: fromUnits(left) } };
      }
      // A public node can be a block behind, and not know yet what the worker signed.
      const isBehind = data?.errorName === "NoRules" || reason.includes("allowance");
      if (!isBehind || tries === 5) throw error;
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
}

export const IRIS = "https://iris-api-sandbox.circle.com/v2";
export type Vouched = { message: Hex; attestation: Hex };

/** Waits until Circle vouches for the dollars that were burned. */
export async function vouched(domain: number, hash: string, seconds: number): Promise<Vouched> {
  const end = Date.now() + seconds * 1000;
  for (let wait = 2500; Date.now() < end; wait = Math.min(wait * 1.2, 8000)) {
    await new Promise((r) => setTimeout(r, wait));
    const reply = await fetch(`${IRIS}/messages/${domain}?transactionHash=${hash}`).catch(() => null);
    if (!reply?.ok) continue;
    const { messages = [] } = (await reply.json()) as { messages?: (Vouched & { status: string })[] };
    const [found] = messages;
    if (found?.status === "complete") return found;
  }
  throw new Error(`Circle hasn't vouched for ${hash} yet`);
}

/** Where the dock's records of tonight begin, to look through once the dollars have left. */
export const ledgerNow = async () => (await server.getLatestLedger()).sequence;

/** Waits until LayerZero or Axelar delivers the message and Seabe's dock pays the dollars out. */
export async function docked(account: string, since: number, seconds: number): Promise<string> {
  const topics = [[nativeToScVal("landed", { type: "symbol" }).toXDR("base64"), new Account(account).toScVal().toXDR("base64")]];
  const filters = [{ type: "contract" as const, contractIds: [deployment.dock], topics }];
  for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
    const { events } = await server.getEvents({ startLedger: since, filters }).catch(() => ({ events: [] }));
    if (events.length > 0) return events[0].txHash;
    await new Promise((r) => setTimeout(r, 6000));
  }
  throw new Error(`Nothing has landed for ${account} yet`);
}

/** Where Circle's message says how much it kept, after a header and five fields before it. */
const KEPT_AT = 148 + 4 + 5 * 32;
export const keptBy = ({ message }: Pick<Vouched, "message">): number => fromUnits(BigInt(slice(message, KEPT_AT, KEPT_AT + 32)));

/** Makes the dollars again on Stellar, in the worker's own account. */
export async function land({ message, attestation }: Vouched): Promise<{ hash: string; lumens: number }> {
  const bytes = (hex: Hex) => Buffer.from(hex.slice(2), "hex");
  return write("agent", FORWARDER, "mint_and_forward", {
    message: bytes(message),
    attestation: bytes(attestation),
  });
}
