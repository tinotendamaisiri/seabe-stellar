import {
  BASE_FEE,
  contract,
  Keypair,
  Networks,
  Operation,
  rpc,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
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
  token: string;
  rule: Rule;
  /** A lower monthly cap the family member chose, if any. */
  member_cap?: bigint | null;
  balance: bigint;
  started_at: bigint;
  period: bigint;
  spent: bigint;
  paused: boolean;
};
/** Most that can be invested in one period: the lower of the two caps. */
export const capOf = ({ rule, member_cap }: Plan) =>
  typeof member_cap === "bigint" && member_cap < rule.period_cap ? member_cap : rule.period_cap;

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
  13: "TokenNotAccepted",
  14: "NothingToCollect",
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

function client(contractId: string, signer?: Keypair): Promise<contract.Client> {
  const publicKey = signer?.publicKey();
  const id = `${contractId}:${publicKey}`;
  let found = clients.get(id);
  if (!found) {
    found = contract.Client.from({
      contractId,
      networkPassphrase: NETWORK,
      rpcUrl: RPC_URL,
      ...(signer && {
        publicKey,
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

async function assemble(
  method: string,
  args: Record<string, unknown>,
  signer?: Keypair,
  contractId = deployment.contractId,
) {
  const c = (await client(contractId, signer)) as unknown as Record<string, Method>;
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
type Options = {
  /** A contract other than Seabe's. */
  contractId?: string;
  /** Someone else whose approval the call needs. `role` still pays the fee. */
  cosigner?: Keypair;
};

const queues = new Map<Role, Promise<unknown>>();

/**
 * Signs and sends one call. An account's transactions are numbered in order,
 * and two sent at once take the same number, so each key sends one at a time.
 */
export function write<T>(
  role: Role,
  method: string,
  args: Record<string, unknown>,
  options: Options = {},
): Promise<Written<T>> {
  return inTurn(role, () => send<T>(role, method, args, options));
}

export function inTurn<T>(role: Role, run: () => Promise<T>): Promise<T> {
  const turn = (queues.get(role) ?? Promise.resolve()).then(run);
  queues.set(role, turn.catch(() => {}));
  return turn;
}

/** Retries a clash with another server using the same key. */
async function send<T>(
  role: Role,
  method: string,
  args: Record<string, unknown>,
  { contractId, cosigner }: Options,
): Promise<Written<T>> {
  for (let attempt = 1; ; attempt++) {
    try {
      const tx = await assemble(method, args, keyFor(role), contractId);
      outcome(tx); // stops here if the contract would refuse, before anything is sent
      if (cosigner) {
        await tx.signAuthEntries({
          address: cosigner.publicKey(),
          signAuthEntry: contract.basicNodeSigner(cosigner, NETWORK).signAuthEntry,
        });
      }
      const sent = await tx.signAndSend();
      return {
        value: unwrap(sent.result) as T,
        hash: sent.sendTransactionResponse!.hash,
      };
    } catch (error) {
      // Another contract's error numbers mean something else.
      if (contractId) throw new Error(`${method} on ${contractId} failed`, { cause: error });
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

/** An account must exist before it can approve anything, so make it one. */
export async function ensureAccount(publicKey: string): Promise<void> {
  const exists = await server.getAccount(publicKey).then(
    () => true,
    () => false,
  );
  if (exists) return;
  await inTurn("sponsor", async () => {
    const payer = keyFor("sponsor");
    const tx = new TransactionBuilder(await server.getAccount(payer.publicKey()), {
      fee: BASE_FEE,
      networkPassphrase: NETWORK,
    })
      .addOperation(Operation.createAccount({ destination: publicKey, startingBalance: "1" }))
      .setTimeout(30)
      .build();
    tx.sign(payer);
    const { hash } = await server.sendTransaction(tx);
    const done = await server.pollTransaction(hash, { attempts: 20 });
    if (done.status !== "SUCCESS") throw new Error(`Could not create ${publicKey}: ${done.status}`);
  });
}
