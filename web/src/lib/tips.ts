import { Asset, Operation, scValToNative, type xdr } from "@stellar/stellar-sdk";
import deployment from "../deployment.json";
import { retrying, send } from "./chain";
import { cents, fromUsd } from "./money";
import { server } from "./network";
import { PER_REQUEST, transfersTo } from "./payments";

export type Tips = { dollars: number; count: number };

/** Every tip the network still remembers for one worker, newest first: about a week. */
export async function tipHistory(worker: string): Promise<{ dollars: number; at: string }[]> {
  const { latestLedger, oldestLedger } = await server.getHealth();
  const found = await transfersTo([worker], oldestLedger + 10, latestLedger);
  return found
    .filter(({ topic }) => scValToNative(topic[1]) !== deployment.broker)
    .map(({ value, ledgerClosedAt }) => ({ dollars: amountOf(value), at: ledgerClosedAt }))
    .reverse();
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

/**
 * Pays a tip by card. On the test network our sponsor account stands in for the
 * client's bank. The payment goes to the workers and nowhere else: people who
 * share a counter are all paid by the same transaction, with the odd cent going
 * to the first.
 */
export async function tipByCard(workers: string[], dollars: number): Promise<string> {
  const asset = new Asset("TUSD", deployment.issuer);
  const total = Math.round(dollars * 100);
  const each = Math.floor(total / workers.length);
  const payments = workers.map((destination, i) => {
    const amount = (i === 0 ? total - each * (workers.length - 1) : each) / 100;
    return (source: string) =>
      Operation.payment({ destination, asset, amount: amount.toFixed(2), source });
  });
  return (await retrying(() => send("sponsor", payments))).hash;
}
