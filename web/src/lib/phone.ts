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

/** What this phone saw of one app: when it was in front, or tokens if it counted those. */
type Seen = { app: string; storeId: string; minutes?: string; tokens?: number };

/** Enough for a day, so that a phone full of small apps doesn't cost a search each. */
const MOST = 12;

/**
 * The apps used on one day, longest first. An AI app whose tokens were counted
 * is there by its tokens, so its minutes don't count as well.
 */
export function seenOn(bridge: Bridge, date: string): Seen[] {
  const counted: Counted[] = JSON.parse(bridge.tokensOn(date));
  const byTokens = new Set(counted.map(({ id }) => id));
  const timed: Timed[] = JSON.parse(bridge.usageOn(date));
  return [
    ...counted.map(({ app, id, tokens }) => ({ app, storeId: id, tokens })),
    ...timed
      .filter(({ id }) => !byTokens.has(id))
      .sort((a, b) => b.minutes - a.minutes)
      .map(({ app, id, when }) => ({ app, storeId: id, minutes: when })),
  ].slice(0, MOST);
}
