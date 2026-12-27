import { cents } from "./money";
import type { Decision } from "./types";

export type Pool = { ticker: string; total: number; parts: { who: string; amount: number }[] };

/** What an agent may really put in, whatever it wrote down. */
export const allowed = (amount: number, canSpend: number) =>
  Number.isFinite(amount) ? cents(Math.max(0, Math.min(amount, canSpend))) : 0;

/**
 * Counts the money behind each share. The one with the most dollars wins if it
 * reaches the broker's minimum; with equal dollars, the one more people want.
 */
export function winner(decisions: Decision[], minimum: number): Pool | null {
  const pools = new Map<string, Pool>();
  for (const { who, amounts } of decisions) {
    for (const [ticker, amount] of Object.entries(amounts)) {
      if (amount <= 0) continue;
      const pool = pools.get(ticker) ?? { ticker, total: 0, parts: [] };
      pool.parts.push({ who, amount });
      pool.total = Math.round((pool.total + amount) * 100) / 100;
      pools.set(ticker, pool);
    }
  }
  const [best] = [...pools.values()]
    .filter((pool) => pool.total >= minimum)
    .sort((a, b) => b.total - a.total || b.parts.length - a.parts.length);
  return best ?? null;
}
