import { randomUUID } from "node:crypto";
import { BadRequest } from "./errors";
import { tipByCard } from "./tips";

/**
 * Card and Apple Pay tips through Stripe's own payment page, so that a client
 * needs no account, app or wallet of ours. Only Stripe's test mode is allowed:
 * nobody's card is charged, and the worker receives test dollars.
 *
 * Without STRIPE_TEST_KEY the tip page pays with a built-in test card instead.
 */
const key = () => {
  const secret = process.env.STRIPE_TEST_KEY;
  return secret && /^(sk|rk)_test_/.test(secret) ? secret : null;
};
export const takesCards = (): boolean => key() !== null;

type Session = { id: string; url: string; payment_status: string; metadata: Record<string, string> };

async function stripe(path: string, body?: Record<string, string>, onlyOnce?: string): Promise<Session> {
  const reply = await fetch(`https://api.stripe.com/v1/checkout/sessions${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${key()}`,
      "stripe-version": "2026-09-30.endive",
      ...(onlyOnce && { "idempotency-key": onlyOnce }),
    },
    body: body && new URLSearchParams(body),
    cache: "no-store",
  });
  const answer = await reply.json();
  if (!reply.ok) throw new Error(`Stripe: ${answer.error?.message ?? reply.status}`);
  return answer;
}

/** Stripe takes nothing smaller, in dollars. */
export const SMALLEST_CARD_TIP = 0.5;

/** Opens a payment page for one tip and returns its address. */
export async function openPayment(
  page: string,
  names: string[],
  workers: string[],
  dollars: number,
): Promise<string> {
  if (!takesCards()) throw new BadRequest("Card payments aren’t set up here.");
  if (dollars < SMALLEST_CARD_TIP) throw new BadRequest("The smallest tip by card is 50 US cents.");
  const session = await stripe("", {
    mode: "payment",
    // Cards bring Apple Pay and Google Pay with them on devices that have those.
    "allowed_payment_method_types[0]": "card",
    // Link would add bank transfers and Klarna to a page meant for one quick tip.
    "wallet_options[link][display]": "never",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(Math.round(dollars * 100)),
    "line_items[0][price_data][product_data][name]": `Tip for ${names.join(", ")}`.slice(0, 200),
    // Stripe allows 500 characters for a value, and an address has 56.
    ...Object.fromEntries(workers.map((address, i) => [`metadata[worker${i}]`, address])),
    "metadata[dollars]": String(dollars),
    success_url: `${page}?paid={CHECKOUT_SESSION_ID}`,
    cancel_url: page,
  });
  return session.url;
}

/**
 * Hands a paid tip to the workers, once. The page may be loaded again or in two
 * tabs, so the first to claim the payment wins: Stripe refuses a second claim
 * under the same key.
 */
export async function deliver(id: string): Promise<{ dollars: number; hash?: string }> {
  const path = `/${encodeURIComponent(id)}`;
  const { payment_status, metadata } = await stripe(path);
  if (payment_status !== "paid") throw new BadRequest("This payment hasn’t gone through.");
  const dollars = Number(metadata.dollars);
  if (metadata.claim) return { dollars, hash: metadata.hash };
  try {
    await stripe(path, { "metadata[claim]": randomUUID() }, `claim-${id}`);
  } catch {
    return { dollars };
  }
  const workers = Object.entries(metadata).flatMap(([name, value]) => (/^worker\d+$/.test(name) ? [value] : []));
  const hash = await tipByCard(workers, dollars);
  await stripe(path, { "metadata[hash]": hash }).catch(console.error);
  return { dollars, hash };
}
