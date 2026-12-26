import type { Usage } from "./usage";

/** What the Seabe app on Android lets this page ask. See MainActivity.java. */
type Bridge = {
  isAllowed(): boolean;
  openSettings(): void;
  today(): string;
  usageOn(date: string): string;
  isCounting(): boolean;
  openCounter(): void;
  countIn(ids: string): void;
  tokensOn(date: string): string;
};

declare global {
  interface Window {
    SeabePhone?: Bridge;
  }
}

type Timed = { app: string; id: string; minutes: number; when: string };
type Counted = { app: string; id: string; tokens: number };

export const phone = () => (typeof window === "undefined" ? undefined : window.SeabePhone);

/** The phone says so when the person comes back to it, perhaps from its settings. */
export const PHONE_EVENT = "seabe-phone";

/** `when` has a bit for each minute of the day, in base64. */
export type PhoneUsage = Usage & { storeId: string; when?: string };

/**
 * Everything used on one day, longest first. An AI app whose tokens were
 * counted is there by its tokens, so its minutes don't count as well.
 */
export function usedOn(bridge: Bridge, date: string): PhoneUsage[] {
  const counted: Counted[] = JSON.parse(bridge.tokensOn(date));
  const byTokens = new Set(counted.map(({ id }) => id));
  const timed: Timed[] = JSON.parse(bridge.usageOn(date));
  return [
    ...counted.map(({ app, id, tokens }) => ({ app, storeId: id, kind: "TOKENS" as const, units: tokens, date })),
    ...timed
      .filter(({ id }) => !byTokens.has(id))
      .sort((a, b) => b.minutes - a.minutes)
      .map(({ app, id, minutes, when }) => ({
        app,
        storeId: id,
        kind: "SCREEN" as const,
        units: minutes,
        date,
        when,
      })),
  ];
}
