import { cents, showUsd } from "./money";
import type { Rules } from "./types";

/** What people can choose from, in the words they read. */
export const INVEST = { all: "Everything", half: "Half", above: "Only what’s above an amount" } as const;
export const BUY = {
  named: "Companies I name",
  known: "Well-known companies",
  funds: "Steady funds",
  agent: "My agent decides",
} as const;
export const NEVER = ["Alcohol", "Tobacco", "Weapons", "Gambling", "Oil and gas"] as const;

/** The two rules that the contract on Stellar keeps by itself. */
export const limitsOf = ({ invest, above, dailyMax }: Rules) => ({
  dailyMax,
  keep: invest === "above" ? above : 0,
});

/** How much of new tips these rules put to work, before the contract's limits. */
export const portionOf = (tips: number, rules?: Rules): number =>
  rules?.invest === "half" ? cents(tips / 2) : tips;

const list = (names: string) => names.split(",").map((name) => name.trim()).filter(Boolean);
export const namedIn = ({ buy, companies }: Rules): string[] => (buy === "named" ? list(companies) : []);
export const bannedIn = ({ neverCompanies }: Rules): string[] => list(neverCompanies);
const neverOf = (rules: Rules) => [...rules.never.map((kind) => kind.toLowerCase()), ...bannedIn(rules)];

/** The rules in one line, for the person who made them. */
export function sumUp(rules: Rules): string {
  const { invest, above, dailyMax, buy } = rules;
  const share = { all: "All my tips", half: "Half my tips", above: `Only above ${showUsd(above)}` }[invest];
  const what = buy === "named" ? namedIn(rules).join(", ") : BUY[buy].toLowerCase();
  const never = neverOf(rules);
  return [share, `up to ${showUsd(dailyMax)} a day`, what, ...(never.length > 0 ? [`never ${never.join(", ")}`] : [])].join(" · ");
}

/** The rules on what to buy, as their agent has to follow them. */
export function orders(rules: Rules): string {
  const wanted = {
    named:
      `They named the companies they want: ${namedIn(rules).join(", ")}. Look these up first, open with the one ` +
      "that fits best, and win the others over to it. Don't bring a fund. Back something else only if the " +
      "table can't be won over.",
    known: "They want well-known companies. Bring a company that people know from daily life, not a fund.",
    funds: "They want steady funds. Bring a fund, not a single company.",
    agent: "They leave the choice of company or fund to you.",
  }[rules.buy];
  const never = neverOf(rules);
  return never.length > 0
    ? `${wanted}\nThey never want to own: ${never.join(", ")}. That includes funds made mostly of these. Never back one.`
    : wanted;
}

export type Check = { text: string; isKept: boolean };

type Outcome = {
  tips: number;
  /** Dollars of theirs that go into the share. */
  amount: number;
  share: string;
  /** Whether they named this company themselves. */
  isNamed: boolean;
  /** The share their agent voted for. */
  vote?: string;
  /** Whether it is one they never want to own. */
  isRefused: boolean;
};

/** Holds what is about to happen to someone's tips against each of their rules. */
export function check(
  rules: Rules,
  { tips, amount, share, isNamed, vote, isRefused }: Outcome,
): Check[] {
  const { invest, above, dailyMax, buy } = rules;
  const money = { all: "All your tips", half: "Half your tips", above: `Only above ${showUsd(above)}` }[invest];
  const never = neverOf(rules);
  return [
    { text: `${money}: ${showUsd(amount)} of ${showUsd(tips)}`, isKept: amount <= portionOf(tips, rules) },
    { text: `Up to ${showUsd(dailyMax)} a day`, isKept: amount <= dailyMax },
    ...(isNamed ? [{ text: `${share}, which you named`, isKept: true }] : []),
    ...(buy === "named" && !isNamed && vote && vote !== share
      ? [{ text: `Your agent voted for ${vote}, and more people wanted ${share}`, isKept: true }]
      : []),
    ...(never.length > 0 ? [{ text: `Never ${never.join(", ")}`, isKept: !isRefused || amount === 0 }] : []),
  ];
}
