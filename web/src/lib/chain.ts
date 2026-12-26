import { contract, Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import deployment from "../deployment.json";

export const RPC_URL = "https://soroban-testnet.stellar.org";
export const NETWORK = Networks.TESTNET;

/** Test dollars have 7 decimals; shares are counted in millionths. */
export const USD_UNIT = 10_000_000;
export const SHARE_UNIT = 1_000_000;

export const usd = (dollars: number) => BigInt(Math.round(dollars * USD_UNIT));
export const fromUsd = (units: bigint) => Number(units) / USD_UNIT;
export const fromShares = (units: bigint) => Number(units) / SHARE_UNIT;

export const server = new rpc.Server(RPC_URL);

export type Rule = { match_bps: number; period_cap: bigint; max_purchase: bigint };
export type Plan = {
  sponsor: string;
  member: string;
  rule: Rule;
  balance: bigint;
  started_at: bigint;
  period: bigint;
  spent: bigint;
  paused: boolean;
};
export type Listing = { price: bigint; held: bigint; issued: bigint; updated_at: bigint };

/** Contract error codes, in the order of `Error` in lib.rs. */
export const CONTRACT_ERRORS: Record<number, string> = {
  1: "PlanNotFound",
  2: "InvalidAmount",
  3: "InvalidRule",
  4: "PlanPaused",
  5: "ReceiptUsed",
  6: "PurchaseTooLarge",
  7: "CapReached",
  8: "NotEnoughFunds",
  9: "NotListed",
  10: "StalePrice",
  11: "NotBacked",
  12: "TooFewShares",
};

/** The contract said no. `code` is one of the names above. */
export class ContractRefusal extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export type Role = "sponsor" | "broker" | "agent";

export function keyFor(role: Role): Keypair {
  const secret = process.env[`${role.toUpperCase()}_SECRET`];
  if (!secret) throw new Error(`${role.toUpperCase()}_SECRET is not set`);
  return Keypair.fromSecret(secret);
}

type Method = (
  args?: Record<string, unknown>,
  options?: { simulate?: boolean },
) => Promise<contract.AssembledTransaction<unknown>>;

const clients = new Map<string, Promise<contract.Client>>();

function client(signer?: Keypair): Promise<contract.Client> {
  const id = signer?.publicKey() ?? "";
  let found = clients.get(id);
  if (!found) {
    found = contract.Client.from({
      contractId: deployment.contractId,
      networkPassphrase: NETWORK,
      rpcUrl: RPC_URL,
      ...(signer && {
        publicKey: id,
        ...contract.basicNodeSigner(signer, NETWORK),
      }),
    });
    clients.set(id, found);
    found.catch(() => clients.delete(id));
  }
  return found;
}

/**
 * The value a call would return. A refusal is read from the simulation, whose
 * error carries the contract's code; the SDK's own message is only the comment
 * next to that code in lib.rs.
 */
function outcome(tx: contract.AssembledTransaction<unknown>): unknown {
  if (tx.simulation && rpc.Api.isSimulationError(tx.simulation)) {
    throw refusal(tx.simulation.error);
  }
  return unwrap(tx.result);
}

function unwrap(result: unknown): unknown {
  const isResult = result !== null && typeof result === "object" && "unwrap" in result;
  return isResult ? (result as contract.Result<unknown>).unwrap() : result;
}

function refusal(message: string): Error {
  const code = CONTRACT_ERRORS[Number(message.match(/Error\(Contract, #(\d+)\)/)?.[1])];
  return code ? new ContractRefusal(code) : new Error(message);
}

async function assemble(method: string, args: Record<string, unknown>, signer?: Keypair) {
  const c = (await client(signer)) as unknown as Record<string, Method>;
  return c[method](args);
}

export async function read<T>(method: string, args: Record<string, unknown> = {}): Promise<T> {
  try {
    return outcome(await assemble(method, args)) as T;
  } catch (error) {
    throw error instanceof ContractRefusal ? error : refusal(String((error as Error).message));
  }
}

type Written<T> = { value: T; hash: string };

const queues = new Map<Role, Promise<unknown>>();

/**
 * Signs and sends one call. An account's transactions are numbered in order,
 * and two sent at once take the same number, so each key sends one at a time.
 */
export function write<T>(
  role: Role,
  method: string,
  args: Record<string, unknown>,
): Promise<Written<T>> {
  const turn = (queues.get(role) ?? Promise.resolve()).then(() => send<T>(role, method, args));
  queues.set(role, turn.catch(() => {}));
  return turn;
}

/** Retries a clash with another server using the same key. */
async function send<T>(
  role: Role,
  method: string,
  args: Record<string, unknown>,
): Promise<Written<T>> {
  for (let attempt = 1; ; attempt++) {
    try {
      const tx = await assemble(method, args, keyFor(role));
      outcome(tx); // stops here if the contract would refuse, before anything is sent
      const sent = await tx.signAndSend();
      return {
        value: unwrap(sent.result) as T,
        hash: sent.sendTransactionResponse!.hash,
      };
    } catch (error) {
      if (error instanceof ContractRefusal) throw error;
      const message = String((error as Error).message);
      if (attempt < 4 && /badSeq|TRY_AGAIN/i.test(message)) {
        await new Promise((r) => setTimeout(r, 1500 * attempt * (0.5 + Math.random())));
        continue;
      }
      throw refusal(message);
    }
  }
}

export const explorerTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const explorerContract = `https://stellar.expert/explorer/testnet/contract/${deployment.contractId}`;
