import { Asset, Operation } from "@stellar/stellar-sdk";
import { unstable_cache } from "next/cache";
import deployment from "../deployment.json";
import { retrying, send } from "./chain";
import { recallList } from "./locker";
import { cents } from "./money";
import { server } from "./network";
import { type Payment, PER_REQUEST, STRETCH, transfersTo } from "./payments";

export type Tips = { dollars: number; count: number };

export type PaidTip = { dollars: number; at: string };
const WEEK_MS = 7 * 86_400_000;

/** What is past never changes, so nobody has to ask Stellar for it twice. Scripts have nowhere to keep it. */
const pastTransfers: typeof transfersTo = process.env.NEXT_RUNTIME
  ? unstable_cache(transfersTo, ["transfers-1"])
  : transfersTo;
/** Stellar's newest ledgers may not be on every one of its servers yet. */
const NEWEST = 20;

/** The payments to these workers, stretch by stretch and all at the same time. */
async function paymentsTo(workers: string[], start: number, latest: number): Promise<Payment[]> {
  const known = [...workers].sort();
  const stretches: Promise<Payment[]>[] = [];
  for (let from = start; from <= latest; ) {
    const end = Math.floor(from / STRETCH) * STRETCH + STRETCH - 1;
    const isPast = from % STRETCH === 0 && end < latest - NEWEST;
    stretches.push((isPast ? pastTransfers : transfersTo)(known, from, Math.min(end, latest)));
    from = end + 1;
  }
  return (await Promise.all(stretches)).flat();
}

/** The tips of about a week, newest first: what Stellar still remembers, and what was paid out on other chains. */
export async function tipHistory(worker: string): Promise<PaidTip[]> {
  const { latestLedger, oldestLedger } = await server.getHealth();
  const [found, abroad] = await Promise.all([
    // The list is only there to look back at. The account opens without it too.
    paymentsTo([worker], oldestLedger + 10, latestLedger).catch((error) => {
      console.error(error);
      return [];
    }),
    recallList<PaidTip>("tips", worker),
  ]);
  const here = found
    .filter(({ from }) => from !== deployment.broker)
    .map(({ dollars, at }) => ({ dollars, at }));
  return [...here, ...abroad.filter(({ at }) => Date.now() - Date.parse(at) < WEEK_MS)].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at),
  );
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
  const found = await Promise.all(groups.map((group) => paymentsTo(group, start, latestLedger)));

  for (const { from, to, dollars, ledger } of found.flat()) {
    const tip = tips.get(to);
    // What the broker pays for sold shares is not a tip.
    if (!tip || ledger <= since.get(to)! || from === deployment.broker) continue;
    tip.dollars = cents(tip.dollars + dollars);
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
