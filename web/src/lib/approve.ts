import { authorizeEntry, type Keypair, scValToNative, xdr } from "@stellar/stellar-sdk";
import deployment from "../deployment.json";
import { toShares, usd } from "./money";
import { NETWORK } from "./network";
import type { Action } from "./types";

/**
 * Runs on a worker's own device, the only place that has their key. It reads
 * what it is asked to sign and refuses anything but what the person chose.
 */
export async function approve(
  action: Action,
  entries: string[],
  until: number,
  keys: Keypair[],
): Promise<string[]> {
  return Promise.all(
    entries.map(async (text) => {
      const entry = xdr.SorobanAuthorizationEntry.fromXdr(text, "base64");
      const key = keys.find((k) => isMine(action, entry.rootInvocation, k.publicKey()));
      if (!key) throw new Error("This isn’t what you asked for, so nothing was signed.");
      return (await authorizeEntry(entry, key, until, NETWORK)).toXdr("base64");
    }),
  );
}

type Call = { contract: string; method: string; args: unknown[] };

function read({ function: called }: xdr.SorobanAuthorizedInvocation): Call | null {
  if (called.type !== "sorobanAuthorizedFunctionTypeContractFn") return null;
  const { contractAddress, functionName, args } = called.contractFn;
  return {
    contract: scValToNative(xdr.ScVal.scvAddress(contractAddress)),
    method: functionName.toString(),
    args: args.map(scValToNative),
  };
}

type Person = { worker: string; limits: { daily_max: bigint; keep: bigint } };

/** Days a permission lasts, as in the contract. */
const PERMISSION_DAYS = 90n;

/** Whether this is exactly the action chosen for this worker, and nothing on top. */
function isMine(action: Action, invocation: xdr.SorobanAuthorizedInvocation, worker: string) {
  const call = read(invocation);
  const isAbroad = action.kind === "abroad" || (action.kind === "sell" && action.isAbroad);
  const seabe = isAbroad ? deployment.abroad : deployment.seabe;
  const token = isAbroad ? deployment.usdc : deployment.token;
  if (call?.contract !== seabe) return false;
  const inner = invocation.subInvocations.map(read);

  if (action.kind === "sell") {
    const [seller, ticker, shares] = call.args;
    return (
      call.method === "sell" &&
      inner.length === 0 &&
      worker === action.address &&
      seller === worker &&
      ticker === action.ticker &&
      shares === toShares(action.shares)
    );
  }

  const chosen =
    action.kind === "join" ? action.people.find((p) => p.address === worker) : action;
  if (call.method !== "set_limits" || !chosen || chosen.address !== worker) return false;
  const mine = (call.args[0] as Person[]).filter((p) => p.worker === worker);
  const daily = usd(chosen.dailyMax);
  return (
    mine.length === 1 &&
    mine[0].limits.daily_max === daily &&
    mine[0].limits.keep === usd(chosen.keep) &&
    inner.every((sub) => {
      if (sub?.contract !== token) return false;
      const [owner, spender, amount] = sub.args;
      if (owner !== worker) return false;
      if (sub.method === "trust") return true;
      return (
        sub.method === "approve" &&
        spender === seabe &&
        amount === daily * PERMISSION_DAYS
      );
    })
  );
}
