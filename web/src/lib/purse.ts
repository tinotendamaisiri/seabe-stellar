import deployment from "../deployment.json";
import { read } from "./chain";
import type { ChainId } from "./chains";
import { cents, fromUsd } from "./money";
import { portionOf } from "./rules";
import { dollarsOn, open } from "./route";
import { signedFor } from "./terms";
import type { Diary, Worker } from "./workers";

/** Where someone's dollars from other chains are now. Those on Stellar have already made the journey. */
export type Abroad = { total: number; here: number; there: { id: ChainId; dollars: number }[] };

/** Circle's dollars that have arrived in someone's account on Stellar. An account that never opened for them has none. */
export const arrived = (address: string): Promise<number> =>
  read<bigint>(deployment.usdc, "balance", { id: address }).then(fromUsd, () => 0);

/** What someone still has on other chains. It counts once their rules are signed for the contract there. */
export const waiting = ({ abroad }: Pick<Worker, "abroad">): Promise<Abroad["there"]> =>
  Promise.all(
    open
      .filter((id) => signedFor(id, abroad))
      .map(async (id) => ({ id, dollars: await dollarsOn(id, abroad!.address) })),
  );

export async function readAbroad(worker: Pick<Worker, "address" | "abroad">): Promise<Abroad> {
  if (!worker.abroad) return { total: 0, here: 0, there: [] };
  const [here, there] = await Promise.all([arrived(worker.address), waiting(worker)]);
  const total = there.reduce((sum, { dollars }) => sum + dollars, here);
  return { total, here, there: there.filter(({ dollars }) => dollars > 0).sort((a, b) => b.dollars - a.dollars) };
}

/** Dollars from abroad that no meeting has dealt with yet. */
export const freshAbroad = ({ total }: Abroad, { kept = 0 }: Pick<Diary, "kept">) => cents(Math.max(0, total - kept));

const today = () => new Date().toISOString().slice(0, 10);

/**
 * What an agent may spend tonight of the tips on Stellar and of those abroad.
 * The daily limit counts for both together, though each contract holds it too.
 */
export function spendable(
  worker: Pick<Worker, "rules">,
  { spent }: Pick<Diary, "spent">,
  { home, left, abroad }: { home: number; left: number; abroad: number },
): number {
  const { rules } = worker;
  const already = spent?.day === today() ? spent.dollars : 0;
  const daily = rules ? rules.dailyMax - already : Infinity;
  return cents(Math.max(0, Math.min(portionOf(home + abroad, rules), daily, Math.min(home, left) + abroad)));
}

export const spentWith = ({ spent }: Pick<Diary, "spent">, dollars: number) => ({
  day: today(),
  dollars: cents((spent?.day === today() ? spent.dollars : 0) + dollars),
});

/** Splits what someone puts in: first the tips on Stellar, then those from abroad. */
export const split = (amount: number, home: number) => {
  const fromHome = cents(Math.min(amount, home));
  return { fromHome, fromAbroad: cents(amount - fromHome) };
};

/** Which chains the money comes from, starting where most of it is. */
export function legs(amount: number, { here, there }: Abroad): { id: ChainId; dollars: number }[] {
  let missing = Math.round((amount - Math.min(amount, here)) * 1e6) / 1e6;
  const found: { id: ChainId; dollars: number }[] = [];
  for (const { id, dollars } of there) {
    if (missing <= 0) break;
    const taken = Math.min(dollars, missing);
    found.push({ id, dollars: taken });
    missing = Math.round((missing - taken) * 1e6) / 1e6;
  }
  return found;
}
