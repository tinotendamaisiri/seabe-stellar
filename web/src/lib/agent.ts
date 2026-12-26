import {
  agentAllowance,
  arcTx,
  depositAddress,
  deskListing,
  receive,
  reportToDesk,
  sendToStellar,
  settle,
  toArc,
} from "./bridge";
import {
  ContractRefusal,
  explorerTx,
  fromShares,
  fromUsd,
  MARKET,
  type Plan,
  read,
  SHARE_UNIT,
  worth,
  write,
} from "./chain";
import { choiceKey, familyChoice, SKIP } from "./choice";
import { dayFingerprint, evidenceFingerprint, memberKey, receiptFor, seal, unseal } from "./fingerprint";
import type { Investigation } from "./investigator";
import { lookUp } from "./lookup";
import type { Person } from "./people";
import type { Session } from "./session";
import { latestQuote, type Share } from "./shelf";
import type { Kind, Usage } from "./usage";

/** Why the agent is asking the family. */
export type Question = "unsure" | "part";

/** A company to choose, with what it holds of the app if it owns only a part. */
export type Choice = Share & { holds?: string };

/** Each thing the agent does, in order, as the app shows it. */
export type Step =
  | { type: "reading" }
  | { type: "read"; usages: Usage[]; assumedToday: boolean; triesToInstruct: boolean }
  | { type: "using"; person: Person; app: string; kind: Kind; units: number; date: string }
  | { type: "remembered"; app: string }
  | { type: "investigating"; app: string }
  | { type: "finding"; finding: Investigation }
  | { type: "ask"; why: Question; app: string; choices: Choice[]; pending: string }
  | { type: "investing"; share: Share; dollars: number }
  | { type: "invested"; person: Person; app: string; share: Share; amount: number; shares: number; url: string }
  | { type: "ordered"; share: Share; dollars: number; url: string; transfer: string }
  | { type: "returned"; share: Share; dollars: number; url: string; transfer: string }
  | { type: "waiting"; person: Person; app: string; share: Share; dollars: number; opensAt: string | null; order: string }
  | { type: "sending"; dollars: number }
  | { type: "sent"; dollars: number; url: string; transfer: string }
  | { type: "arrived"; dollars: number; url: string }
  | { type: "counted"; person: Person; company: string; kind: Kind; units: number; date: string }
  | { type: "collected"; dollars: number; url: string }
  | { type: "stopped"; code: string; reason: string };

export type Use = { planId: number; salt: string; person: Person; usage: Usage };
type Order = Use & { share: Share; evidence: string };
/** A question to the family, and what to remember the answer under. */
type Pending = { use: Use; key: string };
/** An order held until its market opens. */
type Waiting = { leg: "wait"; order: Order };
/** Dollars between two blockchains, and what happens once they land. */
type Transfer =
  | { leg: "in"; planId: number; burn: string; then?: Order }
  | { leg: "channel"; planId: number; burn: string }
  | { leg: "out"; planId: number; burn: string; order: Order };

const REFUSALS: Record<string, string> = {
  PlanPaused: "The pot is paused, so the contract won’t spend anything.",
  NoRate: "The family set no rate for this, so it earns nothing.",
  AlreadyCounted: "This has already been counted. The contract pays for each minute and token once.",
  DailyMaxReached:
    "This app has reached the most that counts in one day. Using it more earns nothing extra.",
  CapReached: "A monthly limit has been reached: the pot’s, or this person’s own.",
  NotEnoughFunds: "There isn’t enough money left in the pot.",
  NoAllowance:
    "The pot needs more money, but the agent has reached the limit you gave it on the other blockchain.",
  TooFewShares: "This is worth too little to buy even a millionth of a share, or the price moved.",
};

/** Takes one app from the time or tokens spent in it to a share, or to the reason why not. */
export async function* handleUsage(
  session: Session,
  person: Person,
  usage: Usage,
): AsyncGenerator<Step> {
  const { app, kind, units, date } = usage;
  yield { type: "using", person, app, kind, units, date };

  // Ask the contract first: no point investigating an app it won't pay for.
  const use: Use = { planId: session.planId, salt: session.salt, person, usage };
  const amount = await amountFor(use);
  if (typeof amount === "string") {
    yield stopped(amount);
    return;
  }

  yield { type: "investigating", app };
  const finding = await lookUp({ app, storeId: usage.storeId, models: usage.models });
  yield { type: "finding", finding };
  yield* decide(use, finding);
}

/** What the contract would pay for this now, or why nothing. */
async function amountFor(use: Use): Promise<bigint | string> {
  const [plan, counted] = await Promise.all([
    read<Plan>("get_plan", { id: use.planId }),
    read<bigint>("get_counted", { day: dayFingerprint(memberOf(use), use.usage) }),
  ]);
  return worth(plan, memberOf(use), use.usage.kind, BigInt(use.usage.units), counted);
}

/** Buys what was proven, asks where the choice is the family's, or says why not. */
async function* decide(use: Use, finding: Investigation): AsyncGenerator<Step> {
  const { app } = use.usage;
  const { share, verdict, guesses, partOwners, evidence } = finding;
  const choice = share ? null : await familyChoice(use, app, finding);
  if (choice) {
    yield { type: "remembered", app };
    if (choice === SKIP) yield skipped(app);
    else yield* invest(use, choice, { source: "family" });
    return;
  }
  const ask = (why: Question, choices: Choice[]): Step => ({
    type: "ask",
    why,
    app,
    choices,
    pending: seal({ use, key: choiceKey(app, finding) } satisfies Pending),
  });
  if (share) yield* invest(use, share, evidence);
  else if (verdict === "unsure") yield ask("unsure", guesses);
  else if (partOwners.length > 0) {
    yield ask("part", partOwners.map(({ share, holds }) => ({ ...share, holds })));
  } else yield { type: "stopped", code: "NothingToBuy", reason: whyNot(finding) };
}

/** Why an app we know the owner of leads to no share. */
function whyNot({ verdict, owner, tradesIn }: Investigation): string {
  const who = owner ?? "The owner";
  if (verdict === "private") {
    return `${who} doesn’t sell shares to the public, so there is nothing to buy. The money stays in the pot.`;
  }
  const where = tradesIn ? `, though they trade here: ${tradesIn}` : "";
  return `${who} has no shares on a blockchain we can reach${where}. The money stays in the pot.`;
}

export const openPending = (sealed: string) => unseal<Pending>(sealed);

/** Carries on after the family picked one of the shares, or chose to skip. */
export async function* handleChoice(use: Use, share: Share | null): AsyncGenerator<Step> {
  if (share) yield* invest(use, share, { source: "family" });
  else yield skipped(use.usage.app);
}

/** Looks again with what the family said, such as the company's name. */
export async function* handleHint(use: Use, hint: string): AsyncGenerator<Step> {
  const { app, storeId, models } = use.usage;
  yield { type: "investigating", app };
  const finding = await lookUp({ app, storeId, models, hint });
  yield { type: "finding", finding };
  yield* decide(use, finding);
}

export const openWaiting = (sealed: string) => unseal<Waiting>(sealed);

/** Tries an order again that was waiting for its market. */
export const handleWaiting = ({ order }: Waiting) => buy(order);

async function* invest(use: Use, share: Share, proof: unknown): AsyncGenerator<Step> {
  yield* buy({ ...use, share, evidence: evidenceFingerprint(proof).toString("hex") });
}

async function* buy(order: Order): AsyncGenerator<Step> {
  const { planId, share, person, usage } = order;
  try {
    const amount = await amountFor(order);
    if (typeof amount === "string") {
      yield stopped(amount);
      return;
    }
    // Look at the market first, so that no money moves for a share without a price.
    const quote = await latestQuote(share.id);
    if (quote.price === null) {
      yield {
        type: "waiting",
        person,
        app: usage.app,
        share,
        dollars: fromUsd(amount),
        opensAt: quote.opensAt,
        order: seal({ leg: "wait", order } satisfies Waiting),
      };
      return;
    }
    // Our test broker quotes the latest price and holds shares for this order.
    const price = toArc(quote.price);
    const wanted = (amount * BigInt(SHARE_UNIT)) / (price * 10n);
    if (wanted === 0n) {
      yield stopped("TooFewShares");
      return;
    }
    const { balance } = await read<Plan>("get_plan", { id: planId });
    if (amount > balance) {
      // Bring over only what this is short of, rounded up to a cent.
      yield* fund(planId, Math.ceil(fromUsd(amount - balance) * 100) / 100, order);
      return;
    }
    yield { type: "investing", share, dollars: fromUsd(amount) };
    yield* sendOrder(order, price, wanted);
  } catch (error) {
    if (!(error instanceof ContractRefusal)) throw error;
    yield stopped(error.code);
  }
}

/** The pot sends the dollars and the order to Arc in one transaction. */
async function* sendOrder(order: Order, price: bigint, wanted: bigint): AsyncGenerator<Step> {
  const { planId, share, usage } = order;
  const listing = await deskListing(share.id);
  const enough = listing.issued + wanted + BigInt(SHARE_UNIT);
  await reportToDesk(share.id, price, listing.held > enough ? listing.held : enough);

  const { value, hash } = await write<bigint>("agent", "invest_abroad", {
    id: planId,
    market: MARKET,
    usage: {
      member: memberOf(order),
      kind: usage.kind,
      day: dayFingerprint(memberOf(order), usage),
      units: BigInt(usage.units),
      ticker: share.id,
      evidence: Buffer.from(order.evidence, "hex"),
      // Accept the price moving by 2% at most between looking and buying.
      min_shares: (wanted * 98n) / 100n || 1n,
    },
  });
  yield {
    type: "ordered",
    share,
    dollars: fromUsd(value),
    url: explorerTx(hash),
    transfer: seal({ leg: "out", planId, burn: hash, order } satisfies Transfer),
  };
}

const memberOf = ({ salt, person }: Use) => memberKey(salt, person).publicKey();

/** Sends dollars from the sponsor's wallet on Arc to the pot on Stellar. */
export const fund = (planId: number, dollars: number, then?: Order) =>
  sendIn(dollars, async () => depositAddress(planId), (burn) => ({ leg: "in", planId, burn, then }));

/** Sends dollars from the same wallet straight into a payment channel. */
export const fundChannel = (planId: number, dollars: number, channel: string) =>
  sendIn(dollars, async () => channel, (burn) => ({ leg: "channel", planId, burn }));

async function* sendIn(
  dollars: number,
  address: () => Promise<string>,
  transferFor: (burn: string) => Transfer,
): AsyncGenerator<Step> {
  if (dollars > (await agentAllowance())) {
    yield stopped("NoAllowance");
    return;
  }
  yield { type: "sending", dollars };
  const burn = await sendToStellar(dollars, await address());
  yield { type: "sent", dollars, url: arcTx(burn), transfer: seal(transferFor(burn)) };
}

export const openTransfer = (sealed: string) => unseal<Transfer>(sealed);

/** Checks on a transfer once. Yields nothing while it is still on its way. */
export async function* arrive(transfer: Transfer): AsyncGenerator<Step> {
  const { planId, burn } = transfer;
  if (transfer.leg !== "out") {
    const got = await receive(burn, transfer.leg === "in" ? planId : null);
    if (!got) return;
    yield { type: "arrived", dollars: got.dollars, url: explorerTx(got.hash) };
    if (transfer.leg === "in" && transfer.then) yield* buy(transfer.then);
    return;
  }
  const { order } = transfer;
  const { share, usage, person } = order;
  const got = await settle(burn, receiptFor(dayFingerprint(memberOf(order), usage), usage.units));
  if (!got) return;
  const url = got.hash ? arcTx(got.hash) : explorerTx(burn);
  if (got.shares > 0n) {
    const [amount, shares] = [got.dollars, fromShares(got.shares)];
    yield { type: "invested", person, app: usage.app, share, amount, shares, url };
  } else if (got.hash) {
    const back = seal({ leg: "in", planId, burn: got.hash } satisfies Transfer);
    yield { type: "returned", share, dollars: got.dollars, url, transfer: back };
  } else {
    const reason = "The broker couldn’t fill this order and sent the dollars back to the pot.";
    yield { type: "stopped", code: "Returned", reason };
  }
}

const stopped = (code: string): Step => ({
  type: "stopped",
  code,
  reason: REFUSALS[code] ?? "The contract refused this.",
});

const skipped = (app: string): Step => ({
  type: "stopped",
  code: "Skipped",
  reason: `You chose not to invest for ${app}. The money stays in the pot.`,
});
