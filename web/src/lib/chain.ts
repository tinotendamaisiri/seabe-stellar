import {
  Address,
  authorizeEntry,
  BASE_FEE,
  contract,
  Keypair,
  Operation,
  rpc,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import deployment from "../deployment.json";
import { NETWORK, RPC_URL, server } from "./network";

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
 * Our own accounts. Each sends its transactions one at a time, so what can
 * happen side by side is spread over them.
 * - sponsor: opens accounts, pays fees and stands in for the client's card.
 * - broker: reports prices.
 * - agent: carries the agents' signed deals and the locked notes.
 */
export type Role = "sponsor" | "broker" | "agent";

export function keyFor(role: Role): Keypair {
  const name = `${role.toUpperCase()}_SECRET`;
  const secret = process.env[name];
  if (!secret) throw new Error(`${name} is not set`);
  return Keypair.fromSecret(secret);
}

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

/** Runs a call without sending it. A refusal is read from the simulation. */
async function simulate(contractId: string, method: string, args: Args, publicKey?: string) {
  const calls = (await client(contractId, publicKey)) as unknown as Record<string, Method>;
  const tx = await calls[method](args);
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
  const code = contractId === deployment.seabe ? REFUSALS[number - 1] : undefined;
  return code ? new Refusal(code) : new Error(message);
}

export async function read<T>(contractId: string, method: string, args: Args = {}): Promise<T> {
  return unwrap((await simulate(contractId, method, args)).result) as T;
}

const queues = new Map<Role, Promise<unknown>>();

/**
 * An account's transactions are numbered in order, and two sent at once take
 * the same number. So each waits for the last, and a clash with another server
 * that uses the same key is tried again.
 */
export function inTurn<T>(role: Role, run: () => Promise<T>): Promise<T> {
  const attempt = async (): Promise<T> => {
    for (let tries = 1; ; tries++) {
      try {
        return await run();
      } catch (error) {
        const clash = /badSeq|TRY_AGAIN/i.test(String((error as Error).message));
        if (!clash || tries === 4) throw error;
        await new Promise((r) => setTimeout(r, 1500 * tries * (0.5 + Math.random())));
      }
    }
  };
  const turn = (queues.get(role) ?? Promise.resolve()).then(attempt);
  queues.set(role, turn.catch(() => {}));
  return turn;
}

/** Sends operations from one of our accounts and waits until they are final. */
export async function send(role: Role, operations: xdr.Operation[], isContractCall = false) {
  const key = keyFor(role);
  const builder = new TransactionBuilder(await server.getAccount(key.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK,
  }).setTimeout(60);
  for (const operation of operations) builder.addOperation(operation);
  const built = builder.build();
  const tx = isContractCall ? await server.prepareTransaction(built) : built;
  tx.sign(key);
  const sent = await server.sendTransaction(tx);
  if (sent.status !== "PENDING") {
    throw new Error(`${sent.status} ${sent.errorResult?.result.type ?? ""} ${sent.hash}`);
  }
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`Transaction ${sent.hash} ended as ${done.status}`);
  return { hash: sent.hash, value: done.returnValue };
}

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
): Promise<{ hash: string; value?: xdr.ScVal }> {
  return inTurn(role, async () => {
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
    return send(role, [Operation.invokeHostFunction({ func, auth })], true);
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
  inTurn("sponsor", async () => {
    const { func } = await unsigned("sponsor", contractId, method, args);
    const auth = signed.map((entry) => xdr.SorobanAuthorizationEntry.fromXdr(entry, "base64"));
    return send("sponsor", [Operation.invokeHostFunction({ func, auth })], true);
  });
