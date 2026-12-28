import {
  Address,
  authorizeEntry,
  BASE_FEE,
  contract,
  Keypair,
  type FeeBumpTransaction,
  Operation,
  rpc,
  type Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import deployment from "../deployment.json";
import { NETWORK, RPC_URL, server } from "./network";
import { derived } from "./secrets";

export type Limits = { agent: string; daily_max: bigint; keep: bigint };
export type Config = { token: string; broker: string; min_order: bigint; max_price_age: bigint };

/** Contract error codes, in the order of `Error` in lib.rs. */
const REFUSALS = [
  "InvalidAmount",
  "NoLimits",
  "OverDailyMax",
  "BelowKeep",
  "NotListed",
  "StalePrice",
  "PriceTooHigh",
  "BelowMinimum",
  "TooFewShares",
  "AlreadyBought",
  "NotEnoughShares",
] as const;
export type RefusalCode = (typeof REFUSALS)[number];

/** Seabe's contract said no. */
export class Refusal extends Error {
  constructor(readonly code: RefusalCode) {
    super(code);
  }
}

/**
 * Our own accounts.
 * - sponsor: opens accounts and stands in for the client's card.
 * - broker: reports prices.
 * - agent: hands in the agents' signed deals and keeps the locked notes.
 */
export type Role = "sponsor" | "broker" | "agent";

export function keyFor(role: Role): Keypair {
  const name = `${role.toUpperCase()}_SECRET`;
  const secret = process.env[name];
  if (!secret) throw new Error(`${name} is not set`);
  return Keypair.fromSecret(secret);
}

/** An operation, once it is known which of our accounts it is for. */
type Approved = (source: string) => xdr.Operation;

type Args = Record<string, unknown>;
type Method = (args?: Args) => Promise<contract.AssembledTransaction<unknown>>;

const clients = new Map<string, Promise<contract.Client>>();

function client(contractId: string, publicKey?: string): Promise<contract.Client> {
  const id = `${contractId}:${publicKey}`;
  let found = clients.get(id);
  if (!found) {
    found = contract.Client.from({
      contractId,
      networkPassphrase: NETWORK,
      rpcUrl: RPC_URL,
      ...(publicKey && { publicKey }),
    });
    clients.set(id, found);
    found.catch(() => clients.delete(id));
  }
  return found;
}

/** The network's public server turns calls away while too many people ask at once. */
async function whenFree<T>(run: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await run();
    } catch (error) {
      const { code, message } = error as { code?: number; message?: string };
      const isFull = code === -32004 || /queue full|Too Many Requests|429/i.test(String(message));
      if (!isFull || tries === 6) throw error;
      await new Promise((r) => setTimeout(r, 500 * tries * (0.5 + Math.random())));
    }
  }
}

/** Runs a call without sending it. A refusal is read from the simulation. */
async function simulate(contractId: string, method: string, args: Args, publicKey?: string) {
  const calls = (await client(contractId, publicKey)) as unknown as Record<string, Method>;
  const tx = await whenFree(() => calls[method](args));
  if (tx.simulation && rpc.Api.isSimulationError(tx.simulation)) {
    throw refusal(tx.simulation.error, contractId);
  }
  return tx;
}

function unwrap(result: unknown): unknown {
  const isResult = result !== null && typeof result === "object" && "unwrap" in result;
  return isResult ? (result as contract.Result<unknown>).unwrap() : result;
}

/** Another contract's error numbers mean something else, so only ours get a name. */
function refusal(message: string, contractId: string): Error {
  const number = Number(message.match(/Error\(Contract, #(\d+)\)/)?.[1]);
  const code = [deployment.seabe, deployment.abroad].includes(contractId) ? REFUSALS[number - 1] : undefined;
  return code ? new Refusal(code) : new Error(message);
}

export async function read<T>(contractId: string, method: string, args: Args = {}): Promise<T> {
  return unwrap((await simulate(contractId, method, args)).result) as T;
}

/**
 * A Stellar account numbers its transactions in order, so two sent at once from
 * the same account clash, and many servers run at the same time. That is why
 * our accounts only approve what happens, while each transaction is sent and
 * paid for by one of many couriers, which hold nothing but test lumens.
 */
const COURIERS = 40;
const busy = new Set<number>();

async function withCourier<T>(run: (courier: Keypair) => Promise<T>): Promise<T> {
  const free = Array.from({ length: COURIERS }, (_, i) => i).filter((i) => !busy.has(i));
  const chosen = free[Math.floor(Math.random() * free.length)];
  if (chosen === undefined) throw new Error("TRY_AGAIN: every courier is on the road");
  busy.add(chosen);
  try {
    return await run(derived("courier", String(chosen)));
  } finally {
    busy.delete(chosen);
  }
}

/** The courier's account, opened by the test network's own faucet the first time. */
async function accountOf(courier: Keypair) {
  const address = courier.publicKey();
  try {
    return await server.getAccount(address);
  } catch {
    await fetch(`https://friendbot.stellar.org?addr=${address}`);
    return server.getAccount(address);
  }
}

/** Tries again when another call got in the way. */
export async function retrying<T>(run: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await run();
    } catch (error) {
      const clash = /badSeq|TRY_AGAIN/i.test(String((error as Error).message));
      if (!clash || tries === 6) throw error;
      await new Promise((r) => setTimeout(r, 1500 * (0.5 + Math.random())));
    }
  }
}

/** Sends operations that one of our accounts approves, and waits until they are final. */
export const send = (role: Role, operations: Approved[], isContractCall = false) =>
  withCourier(async (courier) => {
    const key = keyFor(role);
    const builder = new TransactionBuilder(await accountOf(courier), {
      fee: String(Number(BASE_FEE) * 20),
      networkPassphrase: NETWORK,
    }).setTimeout(60);
    for (const operation of operations) builder.addOperation(operation(key.publicKey()));
    const built = builder.build();
    const tx = isContractCall ? await whenFree(() => server.prepareTransaction(built)) : built;
    tx.sign(courier, key);
    return deliver(tx, isContractCall);
  });

async function deliver(tx: Transaction | FeeBumpTransaction, isContractCall = false) {
  const sent = await server.sendTransaction(tx);
  if (sent.status !== "PENDING") {
    throw new Error(`${sent.status} ${sent.errorResult?.result.type ?? ""} ${sent.hash}`);
  }
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") {
    // It was worked out before someone else's call landed, such as another sign-up. A failed
    // one changes nothing, so it is worked out again. A real refusal shows up while doing that.
    const again = isContractCall && done.status === "FAILED" ? "TRY_AGAIN: " : "";
    throw new Error(`${again}Transaction ${sent.hash} ended as ${done.status}`);
  }
  return { hash: sent.hash, value: done.returnValue, lumens: Number(done.resultXdr.feeCharged) / 1e7 };
}

/** Hands in a transaction that somebody else signed, and pays the network fee for it. */
export const handIn = (signed: Transaction): Promise<{ hash: string }> =>
  withCourier(async (courier) => {
    await accountOf(courier);
    const tx = TransactionBuilder.buildFeeBumpTransaction(courier, String(Number(BASE_FEE) * 20), signed, NETWORK);
    tx.sign(courier);
    return deliver(tx);
  });

/** The call and what everyone in it has to sign, before anyone has. */
async function unsigned(role: Role, contractId: string, method: string, args: Args) {
  const tx = await simulate(contractId, method, args, keyFor(role).publicKey());
  const operation = tx.built!.operations[0];
  if (operation.type !== "invokeHostFunction") throw new Error("Not a contract call");
  return { func: operation.func, entries: tx.simulationData.result.auth };
}

/** Whose signature an entry waits for, or null if the sender's own is enough. */
function signerOf({ credentials }: xdr.SorobanAuthorizationEntry): string | null {
  switch (credentials.type) {
    case "sorobanCredentialsSourceAccount":
      return null;
    case "sorobanCredentialsAddress":
      return Address.fromScAddress(credentials.address.address).toString();
    case "sorobanCredentialsAddressV2":
      return Address.fromScAddress(credentials.addressV2.address).toString();
    default:
      throw new Error(`Seabe can't sign ${credentials.type}`);
  }
}

/** How long a signature stays good: about ten minutes. */
const VALID_LEDGERS = 120;

/** Calls a contract. `signers` are the others whose approval it needs. */
export function write(
  role: Role,
  contractId: string,
  method: string,
  args: Args,
  signers: Keypair[] = [],
): Promise<{ hash: string; value?: xdr.ScVal; lumens: number }> {
  return retrying(async () => {
    const { func, entries } = await unsigned(role, contractId, method, args);
    const until = (await server.getLatestLedger()).sequence + VALID_LEDGERS;
    const auth = await Promise.all(
      entries.map((entry) => {
        const wanted = signerOf(entry);
        if (!wanted) return entry;
        const signer = signers.find((key) => key.publicKey() === wanted);
        if (!signer) throw new Error(`${method} needs a signature from ${wanted}`);
        return authorizeEntry(entry, signer, until, NETWORK);
      }),
    );
    return send(role, [(source) => Operation.invokeHostFunction({ func, auth, source })], true);
  });
}

/** What workers have to sign on their own devices before `submit` can send it. */
export async function toSign(contractId: string, method: string, args: Args) {
  const { entries } = await unsigned("sponsor", contractId, method, args);
  const until = (await server.getLatestLedger()).sequence + VALID_LEDGERS;
  return { entries: entries.map((entry) => entry.toXdr("base64")), until };
}

/** Sends a call that was signed elsewhere. The network checks every signature. */
export const submit = (contractId: string, method: string, args: Args, signed: string[]) =>
  retrying(async () => {
    const { func } = await unsigned("sponsor", contractId, method, args);
    const auth = signed.map((entry) => xdr.SorobanAuthorizationEntry.fromXdr(entry, "base64"));
    return send("sponsor", [(source) => Operation.invokeHostFunction({ func, auth, source })], true);
  });
