import { Asset, Operation, scValToNative, type xdr } from "@stellar/stellar-sdk";
import deployment from "../deployment.json";
import { retrying, send } from "./chain";
import { recallList } from "./locker";
import { cents, fromUsd } from "./money";
import { server } from "./network";
import { PER_REQUEST, transfersTo } from "./payments";

export type Tips = { dollars: number; count: number };

export type PaidTip = { dollars: number; at: string };
const WEEK_MS = 7 * 86_400_000;

/** The tips of about a week, newest first: what Stellar still remembers, and what was paid out on other chains. */
export async function tipHistory(worker: string): Promise<PaidTip[]> {
  const { latestLedger, oldestLedger } = await server.getHealth();
  const [found, abroad] = await Promise.all([
    transfersTo([worker], oldestLedger + 10, latestLedger),
    recallList<PaidTip>("tips", worker),
  ]);
  const here = found
    .filter(({ topic }) => scValToNative(topic[1]) !== deployment.broker)
    .map(({ value, ledgerClosedAt }) => ({ dollars: amountOf(value), at: ledgerClosedAt }));
  return [...here, ...abroad.filter(({ at }) => Date.now() - Date.parse(at) < WEEK_MS)].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at),
  );
}

function amountOf(value: xdr.ScVal): number {
  const data: bigint | { amount: bigint } = scValToNative(value);
  return fromUsd(typeof data === "bigint" ? data : data.amount);
}

/**
 * Reads tips from Stellar itself, not from our own records: every dollar that
 * reached a worker counts, whichever wallet or card machine sent it. `since` is
 * the ledger of each worker's last purchase, or of the day they joined.
 */
export async function tipsSince(since: Map<string, number>): Promise<Map<string, Tips>> {
  const tips = new Map([...since.keys()].map((worker) => [worker, { dollars: 0, count: 0 }]));
  if (since.size === 0) return tips;
  const { latestLedger, oldestLedger } = await server.getHealth();
  const start = Math.max(Math.min(...since.values()) + 1, oldestLedger + 10);
  if (start > latestLedger) return tips;

  const workers = [...since.keys()];
  const groups: string[][] = [];
  while (workers.length > 0) groups.push(workers.splice(0, PER_REQUEST));
  const found = await Promise.all(groups.map((group) => transfersTo(group, start, latestLedger)));

  for (const { ledger, topic, value } of found.flat()) {
    const [, from, to] = topic.map(scValToNative) as string[];
    const tip = tips.get(to);
    // What the broker pays for sold shares is not a tip.
    if (!tip || ledger <= since.get(to)! || from === deployment.broker) continue;
    tip.dollars = cents(tip.dollars + amountOf(value));
    tip.count++;
  }
  return tips;
}

/** Pays tips in Stellar's test dollar, all in one transaction. Our sponsor account stands in for the client's bank. */
export async function tipOnStellar(parts: { worker: string; dollars: number }[]): Promise<string> {
  const asset = new Asset("TUSD", deployment.issuer);
  const payments = parts.map(
    ({ worker, dollars }) =>
      (source: string) =>
        Operation.payment({ destination: worker, asset, amount: dollars.toFixed(2), source }),
  );
  return (await retrying(() => send("sponsor", payments))).hash;
}
