import assert from "node:assert/strict";
import { test } from "node:test";
import { feesFor, inWords, showTiny } from "./fees";
import type { Bought, Trip } from "./types";

const share = { id: "KO", name: "Coca-Cola", exchange: "" };
const part = (who: string) => ({ who, name: who, amount: 1, shares: 0.01 });
const bought: Bought = { share, price: 70, total: 2, url: "", parts: [part("me"), part("other")], fee: 0.01 };
const trip: Trip = { who: "me", name: "me", from: "sepolia", way: "cctp", dollars: 1, sent: "", landed: "x" };

test("a person sees their own fees, and their even part of what Seabe paid", () => {
  const fees = { taken: 0.0001, sending: 0.02, message: 0, receiving: 0.001 };
  const paid = feesFor("me", [{ bought, trips: [{ ...trip, fees }, { ...trip, who: "other", fees }] }]);
  assert.equal(paid.taken, 0.0001);
  assert.ok(Math.abs(paid.bySeabe! - 0.026) < 1e-9);
  assert.equal(inWords(paid), "Your fees: $0.00010. Seabe paid the network, $0.03.".replace("0.00010", "0.0001"));
});

test("older records that don't say what a journey cost don't pretend to", () => {
  assert.equal(inWords(feesFor("me", [{ bought: { ...bought, fee: undefined }, trips: [trip] }])), "Your fees: less than $0.01.");
  assert.equal(inWords(feesFor("me", [{ bought: { ...bought, fee: undefined } }])), "Your fees: $0.00.");
});

test("a tiny fee is not rounded to nothing", () => {
  assert.equal(showTiny(0.00015), "$0.00015");
  assert.equal(showTiny(0), "$0.00");
});
