import { namedIn, neverOf } from "./rules";
import type { Rules } from "./types";

// Apart from rules.ts, which the pages load: what an agent is told stays on the server.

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
