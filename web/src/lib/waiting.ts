import type { Step } from "./agent";

type Waiting = Extract<Step, { type: "waiting" }>;
/** A purchase held until its market opens, and when to look again. */
export type Held = Waiting & { checkAt: number };

/** Markets can open before the first price appears, so then look again soon. */
const SOON_MS = 10 * 60_000;

/** Purchases waiting for a market, kept in this browser for one pot. */
const keyFor = (planId: number) => `seabe-waiting-${planId}`;

export const loadHeld = (planId: number): Held[] =>
  JSON.parse(localStorage.getItem(keyFor(planId)) ?? "[]");

export function saveHeld(planId: number, held: Held[]): void {
  localStorage.setItem(keyFor(planId), JSON.stringify(held));
}

/** Puts off the next check, so that a failed try isn't repeated at once. */
export const later = (held: Held[], order: string): Held[] =>
  held.map((h) => (h.order === order ? { ...h, checkAt: Date.now() + SOON_MS } : h));

/** Adds a purchase, or moves its next check if it was waiting already. */
export function hold(held: Held[], step: Waiting): Held[] {
  const opens = step.opensAt ? Date.parse(step.opensAt) : 0;
  const checkAt = Math.max(opens, Date.now() + (opens > Date.now() ? 0 : SOON_MS));
  return [...held.filter((h) => h.order !== step.order), { ...step, checkAt }];
}
