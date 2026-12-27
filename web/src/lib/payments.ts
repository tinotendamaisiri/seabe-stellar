import { nativeToScVal, type rpc } from "@stellar/stellar-sdk";
import deployment from "../deployment.json";
import { server } from "./network";

const symbol = (text: string) => nativeToScVal(text, { type: "symbol" }).toXdr("base64");
const address = (text: string) => nativeToScVal(text, { type: "address" }).toXdr("base64");

/** The network takes up to five filters with five patterns each. */
const PER_FILTER = 5;
export const PER_REQUEST = 25;

/**
 * Every dollar that reached these accounts from `startLedger` to `latest`, as
 * Stellar recorded it. Browsers call this too, so that an open page doesn't
 * keep our server busy.
 */
export async function transfersTo(workers: string[], startLedger: number, latest: number) {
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
  let page = await server.getEvents({ filters, startLedger, limit: 1000 });
  for (;;) {
    events.push(...page.events);
    const reached = Number(BigInt(page.cursor.split("-")[0]) >> 32n);
    if (reached >= latest || !page.cursor) return events;
    page = await server.getEvents({ filters, cursor: page.cursor, limit: 1000 });
  }
}
