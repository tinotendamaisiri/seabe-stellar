import deployment from "../deployment.json";
import { capOf, fromShares, fromUsd, type Listing, type Plan, read } from "./chain";
import { type Ticker, TICKERS } from "./companies";
import { memberKey } from "./fingerprint";
import type { Session } from "./session";

export type Holding = { ticker: Ticker; shares: number; worth: number };
export type Family = {
  planId: number;
  matchPercent: number;
  monthlyCap: number;
  /** Mom's own lower limit, if she set one. */
  memberCap: number | null;
  /** The lower of the two. */
  cap: number;
  /** Whether dollars can arrive from the other blockchain. */
  crossChain: boolean;
  maxPurchase: number;
  balance: number;
  spent: number;
  paused: boolean;
  holdings: Holding[];
};

/** Everything the app shows about a family, read from Stellar. */
export async function readFamily({ planId, salt }: Session): Promise<Family> {
  const member = memberKey(salt).publicKey();
  const [plan, ...holdings] = await Promise.all([
    read<Plan>("get_plan", { id: planId }),
    ...TICKERS.map(async (ticker) => {
      const units = await read<bigint>("get_holding", { member, ticker });
      if (units === 0n) return null;
      const { price } = await read<Listing>("get_listing", { ticker });
      const shares = fromShares(units);
      return { ticker, shares, worth: shares * fromUsd(price) };
    }),
  ]);
  return {
    planId,
    matchPercent: plan.rule.match_bps / 100,
    monthlyCap: fromUsd(plan.rule.period_cap),
    memberCap: typeof plan.member_cap === "bigint" ? fromUsd(plan.member_cap) : null,
    cap: fromUsd(capOf(plan)),
    crossChain: plan.token === deployment.usdc,
    maxPurchase: fromUsd(plan.rule.max_purchase),
    balance: fromUsd(plan.balance),
    spent: fromUsd(plan.spent),
    paused: plan.paused,
    holdings: holdings.filter((h) => h !== null),
  };
}
