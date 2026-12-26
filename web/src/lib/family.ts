import { deskHoldings, deskListing, fromArc } from "./bridge";
import { fromShares, fromUsd, memberPart, type Plan, read } from "./chain";
import { memberKey } from "./fingerprint";
import { type Person, PERSON_IDS } from "./people";
import type { Session } from "./session";
import { shareById } from "./shelf";
import type { Kind } from "./usage";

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
  /** Set on a device that belongs to one member. The others see the whole pot. */
  me: Person | null;
  /** Dollars for `per` units, up to `dailyMax` units per person, app and day. */
  rates: { kind: Kind; dollars: number; per: number; dailyMax: number }[];
  monthlyCap: number;
  balance: number;
  spent: number;
  paused: boolean;
  members: Member[];
  /** False when Arc didn't answer, so the shares held there are missing. */
  arcAnswers: boolean;
};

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
export async function readFamily({ planId, salt, person }: Session): Promise<Family> {
  const keys = PERSON_IDS.map((person) => memberKey(salt, person).publicKey());
  const [plan, held] = await Promise.all([
    read<Plan>("get_plan", { id: planId }),
    // The rest of the app still works if the other blockchain is down.
    Promise.all(keys.map(heldOnArc)).catch(() => null),
  ]);
  return {
    planId,
    me: person ?? null,
    rates: plan.rule.rates.map(([kind, { price, per, daily_max }]) => ({
      kind,
      dollars: fromUsd(price),
      per,
      dailyMax: Number(daily_max),
    })),
    monthlyCap: fromUsd(plan.rule.period_cap),
    balance: fromUsd(plan.balance),
    spent: fromUsd(plan.spent),
    paused: plan.paused,
    members: PERSON_IDS.map((person, i) => {
      const { cap, spent } = memberPart(plan, keys[i]);
      return {
        person,
        limit: cap === null ? null : fromUsd(cap),
        spent: fromUsd(spent),
        holdings: held?.[i] ?? [],
      };
    }),
    arcAnswers: held !== null,
  };
}
