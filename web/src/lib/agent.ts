import deployment from "../deployment.json";
import {
  agentAllowance,
  arcTx,
  depositAddress,
  deskListing,
  receive,
  reportToDesk,
  sendToPlan,
  settle,
  toArc,
} from "./bridge";
import {
  ContractRefusal,
  explorerTx,
  fromShares,
  fromUsd,
  leftFor,
  type Listing,
  type Plan,
  read,
  SHARE_UNIT,
  usd,
  write,
} from "./chain";
import { evidenceFingerprint, memberKey, receiptFingerprint, seal, unseal } from "./fingerprint";
import { price } from "./format";
import { type Investigation, investigate } from "./investigator";
import { shopKey } from "./memory";
import { type Note, thanks } from "./messenger";
import { toDollars } from "./money";
import type { Person } from "./people";
import { type Payment, readMessage } from "./reader";
import type { Session } from "./session";
import { type Market, type Share, worldQuote } from "./shelf";

/** Why the agent is asking the family. */
export type Question = "unsure" | "franchise";

/** Each thing the agent does, in order, as the app shows it. */
export type Step =
  | { type: "reading" }
  | { type: "read"; person: Person; shop: string; paid: string; dollars: number | null; triesToInstruct: boolean }
  | { type: "remembered"; shop: string }
  | { type: "investigating"; shop: string }
  | { type: "finding"; finding: Investigation }
  | { type: "ask"; why: Question; shop: string; choices: Share[]; pending: string }
  | { type: "investing"; share: Share; dollars: number }
  | { type: "invested"; share: Share; amount: number; shares: number; url: string; note: Note }
  | { type: "ordered"; share: Share; dollars: number; url: string; transfer: string }
  | { type: "returned"; share: Share; dollars: number; url: string; transfer: string }
  | { type: "waiting"; person: Person; shop: string; share: Share; dollars: number; opensAt: string | null; order: string }
  | { type: "sending"; dollars: number }
  | { type: "sent"; dollars: number; url: string; transfer: string }
  | { type: "arrived"; dollars: number; url: string }
  | { type: "paused"; share: Share }
  | { type: "stopped"; code: string; reason: string };

type Purchase = { planId: number; salt: string; person: Person; payment: Payment };
type Order = Purchase & { share: Share; evidence: string };
type Pending = Purchase;
/** An order held until its market opens. */
type Waiting = { leg: "wait"; order: Order };
/** Dollars between two blockchains, and what happens once they land. */
type Transfer =
  | { leg: "in"; planId: number; burn: string; then?: Order }
  | { leg: "out"; planId: number; burn: string; order: Order };

const REFUSALS: Record<string, string> = {
  PlanPaused: "The pot is paused, so the contract won't spend anything.",
  ReceiptUsed: "This payment has already been counted. The contract accepts each one only once.",
  PurchaseTooLarge:
    "This purchase is bigger than the limit you set for a single purchase, so the contract refused it.",
  NotEnoughFunds: "There isn't enough money left in the pot.",
  NotListed: "The broker has no price for this company yet.",
  StalePrice: "The broker's price is too old to use safely.",
  NotBacked: "The broker doesn't hold enough shares to back this, so the contract refused.",
  NoAllowance:
    "The pot needs more money, but the agent has reached the limit you gave it on the other blockchain.",
  TooFewShares: "The amount is too small, or the price moved, so nothing was bought.",
  CapReached:
    "A monthly limit has been reached: the pot's, this market's part of it, or this person's own.",
  TestDollarsOnly:
    "This pot holds test money that can't leave Stellar, and this share is sold on another " +
    "blockchain. Start a pot that pays from your wallet to buy it.",
};

/** Takes one pasted message as far as it can go. */
export async function* handleMessage(
  session: Session,
  person: Person,
  text: string,
): AsyncGenerator<Step> {
  yield { type: "reading" };
  const result = await readMessage(text);
  if (!result.ok) {
    yield { type: "stopped", code: "NotAPayment", reason: result.reason };
    return;
  }
  yield* handlePayment(session, person, result.payment, result.triesToInstruct);
}

/** Takes one payment from a shop's name to a share, or to the reason why not. */
export async function* handlePayment(
  session: Session,
  person: Person,
  payment: Payment,
  triesToInstruct = false,
): AsyncGenerator<Step> {
  yield {
    type: "read",
    person,
    shop: payment.shop,
    paid: price(payment.amount, payment.currency),
    dollars: payment.currency === "USD" ? null : await toDollars(payment.amount, payment.currency),
    triesToInstruct,
  };

  // Ask the contract first: no point investigating a payment it will refuse.
  const receipt = receiptFingerprint(payment.reference);
  if (await read<boolean>("is_receipt_used", { receipt })) {
    yield stopped("ReceiptUsed");
    return;
  }

  const purchase = { planId: session.planId, salt: session.salt, person, payment };
  const answer = session.memory[shopKey(payment.shop, payment.place)];
  if (answer !== undefined) {
    yield { type: "remembered", shop: payment.shop };
    if (answer) yield* invest(purchase, answer, { source: "family" });
    else yield skipped(payment.shop);
    return;
  }

  yield { type: "investigating", shop: payment.shop };
  const finding = await investigate(payment);
  yield { type: "finding", finding };
  yield* decide(purchase, finding);
}

/** Buys what was proven, asks where the choice is the family's, or says why not. */
async function* decide(purchase: Purchase, finding: Investigation): AsyncGenerator<Step> {
  const ask = (why: Question, choices: Share[]): Step => ({
    type: "ask",
    why,
    shop: finding.shop,
    choices,
    pending: seal(purchase satisfies Pending),
  });
  if (finding.share) yield* invest(purchase, finding.share, finding.evidence);
  else if (finding.verdict === "unsure") yield ask("unsure", finding.guesses);
  else if (finding.brand) yield ask("franchise", [finding.brand]);
  else yield { type: "stopped", code: "NotOnAnyBlockchain", reason: whyNot(finding) };
}

/** Why a shop we know the owner of leads to no share. */
function whyNot({ verdict, owner, brandOwner, tradesIn }: Investigation): string {
  const reasons: string[] = [];
  if (verdict === "private") reasons.push(`Nobody can buy shares in ${owner ?? "the owner"}.`);
  else {
    const where = tradesIn ? `, though they trade here: ${tradesIn}` : "";
    reasons.push(`${owner ?? "The owner"} has no shares on any blockchain we can reach${where}.`);
  }
  if (brandOwner) {
    reasons.push(`The brand belongs to ${brandOwner}, whose shares we can't reach either.`);
  }
  return [...reasons, "The money stays in the pot."].join(" ");
}

export const openPending = (sealed: string) => unseal<Pending>(sealed);

/** Carries on after the family picked one of the shares, or chose to skip. */
export async function* handleChoice(purchase: Pending, share: Share | null): AsyncGenerator<Step> {
  if (share) yield* invest(purchase, share, { source: "family" });
  else yield skipped(purchase.payment.shop);
}

/** Looks again with what the family said, such as the company's name. */
export async function* handleHint(purchase: Pending, hint: string): AsyncGenerator<Step> {
  yield { type: "investigating", shop: purchase.payment.shop };
  const finding = await investigate({ ...purchase.payment, hint });
  yield { type: "finding", finding };
  yield* decide(purchase, finding);
}

export const openWaiting = (sealed: string) => unseal<Waiting>(sealed);

/** Tries an order again that was waiting for its market. */
export const handleWaiting = ({ order }: Waiting) => buy(order);

async function* invest(purchase: Purchase, share: Share, proof: unknown): AsyncGenerator<Step> {
  yield* buy({ ...purchase, share, evidence: evidenceFingerprint(proof).toString("hex") });
}

async function* buy(order: Order): AsyncGenerator<Step> {
  const { planId, payment, share } = order;
  const dollars = await toDollars(payment.amount, payment.currency);
  if (dollars === null) {
    const reason = `We have no exchange rate for ${payment.currency}, so nothing was bought.`;
    yield { type: "stopped", code: "NoRate", reason };
    return;
  }
  try {
    const plan = await read<Plan>("get_plan", { id: planId });
    const crossChain = plan.token === deployment.usdc;
    if (share.market === "WORLD" && !crossChain) {
      yield stopped("TestDollarsOnly");
      return;
    }
    const paid = usd(dollars);
    const left = leftFor(plan, memberOf(order), share.market);
    const match = (paid * BigInt(plan.rule.match_bps)) / 10_000n;
    const amount = match < left ? match : left;
    const allowed = !plan.paused && paid <= plan.rule.max_purchase && amount > 0n;
    // Look at the market first, so that no money moves for a share without a price.
    const quote = share.market === "WORLD" ? await worldQuote(share.id) : null;
    if (allowed && quote?.price === null) {
      yield {
        type: "waiting",
        person: order.person,
        shop: payment.shop,
        share,
        dollars: fromUsd(amount),
        opensAt: quote.opensAt,
        order: seal({ leg: "wait", order } satisfies Waiting),
      };
      return;
    }
    if (quote?.price === null) {
      const over = paid > plan.rule.max_purchase ? "PurchaseTooLarge" : "CapReached";
      yield stopped(plan.paused ? "PlanPaused" : over);
      return;
    }
    if (allowed && amount > plan.balance && crossChain) {
      // Bring over only what this purchase is short of, rounded up to a cent.
      yield* fund(planId, Math.ceil(fromUsd(amount - plan.balance) * 100) / 100, order);
      return;
    }
    yield { type: "investing", share, dollars: fromUsd(amount > 0n ? amount : 0n) };
    yield* quote ? buyAbroad(order, paid, amount, quote.price) : buyInHarare(order, paid, amount);
  } catch (error) {
    if (!(error instanceof ContractRefusal)) throw error;
    yield stopped(error.code);
  }
}

async function* buyInHarare(order: Order, paid: bigint, amount: bigint): AsyncGenerator<Step> {
  const { planId, share } = order;
  const listing = await read<Listing>("get_listing", { ticker: share.id });
  if (listing.issued > listing.held) {
    // The broker holds fewer shares than families were promised.
    await write("agent", "agent_pause", { id: planId });
    yield { type: "paused", share };
    return;
  }
  const expected = (amount * BigInt(SHARE_UNIT)) / listing.price;
  const { value, hash } = await write<{ amount: bigint; shares: bigint }>("agent", "invest", {
    id: planId,
    purchase: orderFor(order, paid, expected),
  });
  yield invested(order, fromUsd(value.amount), fromShares(value.shares), explorerTx(hash));
}

/** The pot sends the dollars and the order to Arc in one transaction. */
async function* buyAbroad(
  order: Order,
  paid: bigint,
  amount: bigint,
  live: number,
): AsyncGenerator<Step> {
  const { planId, share } = order;
  // Our test broker quotes the latest price and holds shares for this order.
  const quote = toArc(live);
  const wanted = (amount * BigInt(SHARE_UNIT)) / (quote * 10n);
  const listing = await deskListing(share.id);
  const enough = listing.issued + wanted + BigInt(SHARE_UNIT);
  await reportToDesk(share.id, quote, listing.held > enough ? listing.held : enough);

  const { value, hash } = await write<bigint>("agent", "invest_abroad", {
    id: planId,
    market: share.market satisfies Market,
    purchase: orderFor(order, paid, wanted),
  });
  yield {
    type: "ordered",
    share,
    dollars: fromUsd(value),
    url: explorerTx(hash),
    transfer: seal({ leg: "out", planId, burn: hash, order } satisfies Transfer),
  };
}

const memberOf = ({ salt, person }: Purchase) => memberKey(salt, person).publicKey();

const orderFor = (order: Order, paid: bigint, expected: bigint) => ({
  member: memberOf(order),
  receipt: receiptFingerprint(order.payment.reference),
  paid,
  ticker: order.share.id,
  evidence: Buffer.from(order.evidence, "hex"),
  // Accept the price moving by 2% at most between looking and buying.
  min_shares: (expected * 98n) / 100n || 1n,
});

function invested(order: Order, amount: number, shares: number, url: string): Step {
  const { payment, share, person } = order;
  const note = thanks({
    spent: price(payment.amount, payment.currency),
    shop: payment.shop,
    added: `$${amount.toFixed(2)}`,
    shares: shares.toFixed(4),
    company: share.name,
    shona: person === "mom",
  });
  return { type: "invested", share, amount, shares, url, note };
}

/** Sends dollars from the sponsor's wallet on Arc to the pot on Stellar. */
export async function* fund(planId: number, dollars: number, then?: Order): AsyncGenerator<Step> {
  if (dollars > (await agentAllowance())) {
    yield stopped("NoAllowance");
    return;
  }
  yield { type: "sending", dollars };
  const burn = await sendToPlan(dollars, await depositAddress(planId));
  const transfer = seal({ leg: "in", planId, burn, then } satisfies Transfer);
  yield { type: "sent", dollars, url: arcTx(burn), transfer };
}

export const openTransfer = (sealed: string) => unseal<Transfer>(sealed);

/** Checks on a transfer once. Yields nothing while it is still on its way. */
export async function* arrive(transfer: Transfer): AsyncGenerator<Step> {
  const { planId, burn } = transfer;
  if (transfer.leg === "in") {
    const got = await receive(planId, burn);
    if (!got) return;
    yield { type: "arrived", dollars: got.dollars, url: explorerTx(got.hash) };
    if (transfer.then) yield* buy(transfer.then);
    return;
  }
  const { order } = transfer;
  const got = await settle(burn, receiptFingerprint(order.payment.reference));
  if (!got) return;
  const url = got.hash ? arcTx(got.hash) : explorerTx(burn);
  if (got.shares > 0n) {
    yield invested(order, got.dollars, fromShares(got.shares), url);
  } else if (got.hash) {
    const back = seal({ leg: "in", planId, burn: got.hash } satisfies Transfer);
    yield { type: "returned", share: order.share, dollars: got.dollars, url, transfer: back };
  } else {
    const reason = "The broker couldn't fill this order and sent the dollars back to the pot.";
    yield { type: "stopped", code: "Returned", reason };
  }
}

const stopped = (code: string): Step => ({
  type: "stopped",
  code,
  reason: REFUSALS[code] ?? "The contract refused this purchase.",
});

const skipped = (shop: string): Step => ({
  type: "stopped",
  code: "Skipped",
  reason: `You chose not to invest for ${shop}. The money stays in the pot.`,
});
