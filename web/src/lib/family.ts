import deployment from "../deployment.json";
import { deskHoldings, deskListing, fromArc } from "./bridge";
import {
  fromShares,
  fromUsd,
  type Listing,
  marketPart,
  memberPart,
  type Plan,
  read,
} from "./chain";
import { memberKey } from "./fingerprint";
import { type Person, PERSON_IDS } from "./people";
import type { Session } from "./session";
import { HARARE_PRICES, type Market, MARKET_IDS, shareById } from "./shelf";

export type Holding = { id: string; name: string; shares: number; worth: number };
export type Member = {
  person: Person;
  /** Their own lower monthly limit, if they set one. */
  limit: number | null;
  spent: number;
  holdings: Holding[];
};
export type Family = {
  planId: number;
  matchPercent: number;
  monthlyCap: number;
  maxPurchase: number;
  balance: number;
  spent: number;
  paused: boolean;
  /** Whether the pot's dollars can travel to and from the other blockchain. */
  crossChain: boolean;
  markets: { market: Market; percent: number; cap: number; spent: number }[];
  members: Member[];
  /** False when Arc didn't answer, so the shares held there are missing. */
  arcAnswers: boolean;
};

async function heldInHarare(member: string): Promise<Holding[]> {
  const held = await Promise.all(
    Object.entries(HARARE_PRICES).map(async ([ticker, { name }]) => {
      const units = await read<bigint>("get_holding", { member, ticker });
      if (units === 0n) return [];
      const { price } = await read<Listing>("get_listing", { ticker });
      const shares = fromShares(units);
      return [{ id: ticker, name, shares, worth: shares * fromUsd(price) }];
    }),
  );
  return held.flat();
}

async function heldOnArc(member: string): Promise<Holding[]> {
  return Promise.all(
    (await deskHoldings(member)).map(async ({ ticker, units }) => {
      const [{ price }, share] = await Promise.all([deskListing(ticker), shareById(ticker)]);
      const shares = fromShares(units);
      return { id: ticker, name: share?.name ?? ticker, shares, worth: shares * fromArc(price) };
    }),
  );
}

/** Everything the app shows about a family, read from both blockchains. */
export async function readFamily({ planId, salt }: Session): Promise<Family> {
  const keys = PERSON_IDS.map((person) => memberKey(salt, person).publicKey());
  const [plan, harare, world] = await Promise.all([
    read<Plan>("get_plan", { id: planId }),
    Promise.all(keys.map(heldInHarare)),
    // The rest of the app still works if the other blockchain is down.
    Promise.all(keys.map(heldOnArc)).catch(() => null),
  ]);
  return {
    planId,
    matchPercent: plan.rule.match_bps / 100,
    monthlyCap: fromUsd(plan.rule.period_cap),
    maxPurchase: fromUsd(plan.rule.max_purchase),
    balance: fromUsd(plan.balance),
    spent: fromUsd(plan.spent),
    paused: plan.paused,
    crossChain: plan.token === deployment.usdc,
    markets: MARKET_IDS.map((market) => {
      const { cap, spent } = marketPart(plan, market);
      const percent = (new Map(plan.rule.split).get(market) ?? 0) / 100;
      return { market, percent, cap: fromUsd(cap), spent: fromUsd(spent) };
    }),
    members: PERSON_IDS.map((person, i) => {
      const { cap, spent } = memberPart(plan, keys[i]);
      return {
        person,
        limit: cap === null ? null : fromUsd(cap),
        spent: fromUsd(spent),
        holdings: [...harare[i], ...(world?.[i] ?? [])],
      };
    }),
    arcAnswers: world !== null,
  };
}
