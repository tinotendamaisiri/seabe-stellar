import { nativeToScVal, type rpc, scValToNative, type xdr } from "@stellar/stellar-sdk";
import deployment from "../deployment.json";
import { fromUsd } from "./money";
import { server } from "./network";

const symbol = (text: string) => nativeToScVal(text, { type: "symbol" }).toXdr("base64");
const address = (text: string) => nativeToScVal(text, { type: "address" }).toXdr("base64");

/** The network takes up to five filters with five patterns each. */
const PER_FILTER = 5;
export const PER_REQUEST = 25;

/** One payment, as Stellar recorded it. */
export type Payment = { from: string; to: string; dollars: number; ledger: number; at: string };

/** Stellar's public server looks through about this many ledgers for one answer. */
export const STRETCH = 10_000;
/** While it is busy, some answers never come, and the same question a moment later is answered at once. */
const PATIENCE_MS = 5000;
const TRIES = 5;

async function ask(request: rpc.Api.GetEventsRequest): Promise<rpc.Api.GetEventsResponse> {
  for (let tries = 1; ; tries++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, fail) => {
      timer = setTimeout(() => fail(new Error("Stellar's server took too long")), PATIENCE_MS);
    });
    try {
      return await Promise.race([server.getEvents(request), late]);
    } catch (error) {
      if (tries === TRIES) throw error;
      await new Promise((done) => setTimeout(done, 300 * tries));
    } finally {
      clearTimeout(timer);
    }
  }
}

function read({ topic, value, ledger, ledgerClosedAt }: rpc.Api.EventResponse): Payment {
  const [, from, to] = topic.map(scValToNative) as string[];
  return { from, to, dollars: amountOf(value), ledger, at: ledgerClosedAt };
}

function amountOf(value: xdr.ScVal): number {
  const data: bigint | { amount: bigint } = scValToNative(value);
  return fromUsd(typeof data === "bigint" ? data : data.amount);
}

/**
 * Every dollar that reached these accounts from `startLedger` to `latest`, as
 * Stellar recorded it. Browsers call this too, so that an open page doesn't
 * keep our server busy.
 */
export async function transfersTo(workers: string[], startLedger: number, latest: number): Promise<Payment[]> {
  const patterns = workers.map((to) => [symbol("transfer"), "*", address(to), "*"]);
  const filters: rpc.Api.EventFilter[] = [];
  while (patterns.length > 0) {
    filters.push({
      type: "contract",
      contractIds: [deployment.token],
      topics: patterns.splice(0, PER_FILTER),
    });
  }
  const events: rpc.Api.EventResponse[] = [];
  // One answer covers a limited stretch of time, so read on until the present.
  let page = await ask({ filters, startLedger, limit: 1000 });
  for (;;) {
    events.push(...page.events.filter(({ ledger }) => ledger <= latest));
    const reached = Number(BigInt(page.cursor.split("-")[0]) >> 32n);
    if (reached >= latest || !page.cursor) return events.map(read);
    page = await ask({ filters, cursor: page.cursor, limit: 1000 });
  }
}
