import { cents, showUsd } from "./money";
import type { Decision, Line, Seat, Share } from "./types";

export type Pool = { ticker: string; people: number; total: number; parts: { who: string; amount: number }[] };

/** What an agent may really put in, whatever it wrote down. */
export const allowed = (amount: number, canSpend: number) =>
  Number.isFinite(amount) ? cents(Math.max(0, Math.min(amount, canSpend))) : 0;

/** How many people an agent speaks for. The name of a sample group starts with it: "42 hotel maids". */
export const headsOf = ({ name, isSample }: Pick<Seat, "name" | "isSample">) =>
  (isSample && Number.parseInt(name, 10)) || 1;

/** What agents may do when an investment asks for a least amount from each person: enough, or nothing. */
export function atLeast(decision: Decision, least: number, canSpend: number): Decision {
  if (canSpend >= least) {
    const enough = Object.entries(decision.amounts).filter(([, amount]) => amount >= least);
    return { ...decision, amounts: Object.fromEntries(enough) };
  }
  const why = `The minimum is ${showUsd(least)}, and my person’s rules allow ${showUsd(canSpend)}. I follow the rules, so the money stays out.`;
  return { ...decision, amounts: {}, why };
}

/**
 * Counts the people who want each share. The one with the most of them wins if its
 * money reaches the broker's minimum; with equally many people, the one with more
 * dollars. Whoever keeps their money out has no say in what the others buy.
 */
export function winner(decisions: Decision[], minimum: number): Pool | null {
  const pools = new Map<string, Pool>();
  for (const { who, vote, heads = 1, amounts } of decisions) {
    for (const [ticker, amount] of Object.entries(amounts)) {
      if (amount <= 0) continue;
      const pool = pools.get(ticker) ?? { ticker, people: 0, total: 0, parts: [] };
      pool.parts.push({ who, amount });
      pool.total = Math.round((pool.total + amount) * 100) / 100;
      if (vote === ticker) pool.people += heads;
      pools.set(ticker, pool);
    }
  }
  const [best] = [...pools.values()]
    .filter((pool) => pool.people > 0 && pool.total >= minimum)
    .sort((a, b) => b.people - a.people || b.total - a.total);
  return best ?? null;
}

/** The share most people are for during the talk, going by what each agent said last. */
export function leading(seats: Seat[], lines: Line[]) {
  const last = new Map(lines.map((line) => [line.who, line]));
  const pools = new Map<string, { share: Share; people: number; dollars: number }>();
  for (const seat of seats) {
    const line = last.get(seat.who);
    if (!line?.backs) continue;
    const pool = pools.get(line.backs.id) ?? { share: line.backs, people: 0, dollars: 0 };
    pool.people += headsOf(seat);
    pool.dollars += line.upTo;
    pools.set(line.backs.id, pool);
  }
  return [...pools.values()].sort((a, b) => b.people - a.people || b.dollars - a.dollars).at(0);
}
