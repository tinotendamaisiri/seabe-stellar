/** The two things a family can put a rate on, as the contract names them. */
export const KINDS = ["SCREEN", "TOKENS"] as const;
export type Kind = (typeof KINDS)[number];

/** How much one person used one app on one day. */
export type Usage = {
  /** Any app or AI tool, as its screen calls it. */
  app: string;
  /** The phone's own name for it, such as com.example.app. */
  storeId?: string;
  /** For AI tools: the models that used the tokens. */
  models?: string[];
  /** Which device counted this, so that two of them add up. Set by the server. */
  source?: string;
  /** The company behind it, if several apps or devices count toward its day. */
  company?: string;
  kind: Kind;
  /** The day's total: minutes of screen time, or AI tokens. */
  units: number;
  /** YYYY-MM-DD where the person is. */
  date: string;
};

/** Case and punctuation don't make a different app. */
export const appKey = (app: string) =>
  app
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+]+/gu, " ")
    .trim();

const count = (n: number, unit: string) => `${n.toLocaleString("en-US")} ${unit}${n === 1 ? "" : "s"}`;

/** "1 hour 12 minutes" or "12,500 tokens". */
export function amountOf({ kind, units }: Pick<Usage, "kind" | "units">): string {
  if (kind === "TOKENS") return count(units, "AI token");
  const parts = [
    units >= 60 && count(Math.floor(units / 60), "hour"),
    units % 60 > 0 && count(units % 60, "minute"),
  ];
  return parts.filter(Boolean).join(" ");
}

const DAY_MS = 86_400_000;
export const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

/** The furthest back a day still counts. */
export const OLDEST_DAYS = 7;
export const isRecent = (date: string, today: string) =>
  date <= today && date >= addDays(today, -OLDEST_DAYS);

/** The date where the reader is, not in London. */
export const localToday = () => new Date().toLocaleDateString("en-CA");

/** The visitor's own date, as long as it can be today somewhere on Earth. */
export const isTodaySomewhere = (date: string) => {
  const now = new Date().toISOString().slice(0, 10);
  return date >= addDays(now, -1) && date <= addDays(now, 1);
};
