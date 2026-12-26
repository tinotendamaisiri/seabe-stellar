import {
  ContractRefusal,
  explorerTx,
  fromShares,
  fromUsd,
  type Listing,
  type Plan,
  read,
  SHARE_UNIT,
  usd,
  write,
} from "./chain";
import { COMPANIES, type Ticker } from "./companies";
import { evidenceFingerprint, receiptFingerprint, seal, unseal } from "./fingerprint";
import { type Investigation, investigate } from "./investigator";
import { type Note, withShona } from "./messenger";
import { knownShop, type Memory, recall } from "./memory";
import { type Payment, readMessage } from "./reader";

/** Each thing the agent does, in order, as the app shows it. */
export type Step =
  | { type: "reading" }
  | { type: "read"; shop: string; dollars: number; triesToInstruct: boolean }
  | { type: "remembered"; shop: string; ticker: Ticker | null; by: "family" | "everyone" }
  | { type: "investigating"; shop: string }
  | { type: "finding"; finding: Investigation }
  | { type: "ask"; shop: string; guess: Ticker | null; pending: string }
  | { type: "investing"; ticker: Ticker; dollars: number }
  | { type: "invested"; ticker: Ticker; amount: number; shares: number; url: string; note: Note }
  | { type: "paused"; ticker: Ticker }
  | { type: "stopped"; code: string; reason: string };

type Pending = { planId: number; payment: Payment };

const REFUSALS: Record<string, string> = {
  PlanPaused: "This plan is paused, so the contract won't spend anything.",
  ReceiptUsed: "This payment has already been counted. The contract accepts each one only once.",
  PurchaseTooLarge:
    "This purchase is bigger than the limit you set for a single purchase, so the contract refused it.",
  CapReached: "This month's limit has been reached, so the contract won't spend any more.",
  NotEnoughFunds: "There isn't enough money left in the plan.",
  NotListed: "The broker doesn't sell this company yet.",
  StalePrice: "The broker's price is too old to use safely.",
  NotBacked: "The broker doesn't hold enough shares to back this, so the contract refused.",
  TooFewShares: "The amount is too small, or the price moved, so nothing was bought.",
};

/** Takes one pasted message as far as it can go. */
export async function* handleMessage(
  planId: number,
  text: string,
  memory: Memory,
): AsyncGenerator<Step> {
  yield { type: "reading" };
  const result = await readMessage(text);
  if (!result.ok) {
    yield { type: "stopped", code: "NotAPayment", reason: result.reason };
    return;
  }
  const { payment } = result;
  yield {
    type: "read",
    shop: payment.shop,
    dollars: payment.dollars,
    triesToInstruct: result.triesToInstruct,
  };

  // Ask the contract first: no point investigating a payment it will refuse.
  const receipt = receiptFingerprint(payment.reference);
  if (await read<boolean>("is_receipt_used", { receipt })) {
    yield stopped("ReceiptUsed");
    return;
  }

  const familyAnswer = recall(memory, payment.shop);
  if (familyAnswer !== undefined) {
    yield { type: "remembered", shop: payment.shop, ticker: familyAnswer, by: "family" };
    if (familyAnswer) {
      yield* invest(planId, payment, familyAnswer, { source: "family" });
    } else {
      yield notOwned(payment.shop);
    }
    return;
  }

  let finding = knownShop(payment.shop);
  if (finding) {
    yield { type: "remembered", shop: finding.shop, ticker: finding.ticker, by: "everyone" };
  } else {
    yield { type: "investigating", shop: payment.shop };
    finding = await investigate(payment.shop);
  }
  yield { type: "finding", finding };

  if (finding.verdict === "sure" && finding.ticker) {
    yield* invest(planId, payment, finding.ticker, finding.evidence);
  } else if (finding.verdict === "not_listed") {
    yield notOwned(finding.shop);
  } else {
    yield {
      type: "ask",
      shop: payment.shop,
      guess: finding.ticker,
      pending: seal({ planId, payment } satisfies Pending),
    };
  }
}

export const openPending = (sealed: string) => unseal<Pending>(sealed);

/** Carries on after the family has said which company a shop belongs to. */
export async function* handleAnswer(
  { planId, payment }: Pending,
  ticker: Ticker | null,
): AsyncGenerator<Step> {
  if (ticker) yield* invest(planId, payment, ticker, { source: "family" });
  else yield notOwned(payment.shop);
}

async function* invest(
  planId: number,
  payment: Payment,
  ticker: Ticker,
  evidence: unknown,
): AsyncGenerator<Step> {
  try {
    const [plan, listing] = await Promise.all([
      read<Plan>("get_plan", { id: planId }),
      read<Listing>("get_listing", { ticker }),
    ]);
    if (listing.issued > listing.held) {
      // The broker holds fewer shares than families were promised.
      await write("agent", "agent_pause", { id: planId });
      yield { type: "paused", ticker };
      return;
    }
    const purchase = usd(payment.dollars);
    const left = plan.rule.period_cap - plan.spent;
    const match = (purchase * BigInt(plan.rule.match_bps)) / 10_000n;
    const amount = match < left ? match : left;
    yield { type: "investing", ticker, dollars: fromUsd(amount) };

    const expected = (amount * BigInt(SHARE_UNIT)) / listing.price;
    const { value, hash } = await write<{ amount: bigint; shares: bigint }>("agent", "invest", {
      id: planId,
      receipt: receiptFingerprint(payment.reference),
      purchase,
      ticker,
      evidence: evidenceFingerprint(evidence),
      // Accept the price moving by 2% at most between looking and buying.
      min_shares: (expected * 98n) / 100n || 1n,
    });
    const bought = { amount: fromUsd(value.amount), shares: fromShares(value.shares) };
    yield {
      type: "invested",
      ticker,
      ...bought,
      url: explorerTx(hash),
      note: await thanks(payment, ticker, bought),
    };
  } catch (error) {
    if (!(error instanceof ContractRefusal)) throw error;
    yield stopped(error.code);
  }
}

function thanks(
  payment: Payment,
  ticker: Ticker,
  { amount, shares }: { amount: number; shares: number },
): Promise<Note> {
  const { name } = COMPANIES[ticker];
  const facts = [`$${payment.dollars.toFixed(2)}`, `$${amount.toFixed(2)}`, shares.toFixed(4), name];
  return withShona(
    `You spent ${facts[0]} at ${payment.shop}. Your family added ${facts[1]}, and you now own ` +
      `${facts[2]} more of a share in ${name}, the company behind it.`,
    facts,
  );
}

const stopped = (code: string): Step => ({
  type: "stopped",
  code,
  reason: REFUSALS[code] ?? "The contract refused this purchase.",
});

const notOwned = (shop: string): Step => ({
  type: "stopped",
  code: "NotOnBrokerList",
  reason: `No company our broker sells owns ${shop}, so nothing was spent.`,
});
