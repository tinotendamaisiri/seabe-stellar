import assert from "node:assert/strict";
import { test } from "node:test";
import { orders } from "./orders";
import { bannedIn, check, limitsOf, namedIn, portionOf, sumUp } from "./rules";
import type { Rules } from "./types";

const rules = (changes: Partial<Rules> = {}): Rules => ({
  ...{ invest: "half", above: 0, dailyMax: 5, buy: "named", companies: "Nike, Toyota" },
  ...{ never: ["Tobacco"], neverCompanies: "Shell" },
  ...changes,
});

test("half of the tips means half, and everything means all of them", () => {
  assert.equal(portionOf(9, rules()), 4.5);
  assert.equal(portionOf(9, rules({ invest: "all" })), 9);
  assert.equal(portionOf(9), 9);
});

test("the contract is told to leave money alone only for whoever asked for that", () => {
  assert.deepEqual(limitsOf(rules({ invest: "above", above: 40 })), { dailyMax: 5, keep: 40 });
  assert.deepEqual(limitsOf(rules({ invest: "all", above: 40 })), { dailyMax: 5, keep: 0 });
});

test("named companies count only while the rule is to buy what was named", () => {
  assert.deepEqual(namedIn(rules()), ["Nike", "Toyota"]);
  assert.deepEqual(namedIn(rules({ buy: "funds" })), []);
  assert.deepEqual(bannedIn(rules({ neverCompanies: " Shell ,, BP" })), ["Shell", "BP"]);
});

test("the agent and its person read the same rules", () => {
  assert.equal(sumUp(rules()), "Half my tips · up to $5.00 a day · Nike, Toyota · never tobacco, Shell");
  assert.match(orders(rules()), /Nike, Toyota[\s\S]*never want to own: tobacco, Shell/);
  assert.doesNotMatch(orders(rules({ never: [], neverCompanies: "" })), /never/);
});

test("the verdict shows a rule as broken when it is", () => {
  const outcome = { tips: 12, amount: 5, share: "Coca-Cola", isNamed: false, vote: "Nike", isRefused: false };
  assert.ok(check(rules(), outcome).every(({ isKept }) => isKept));
  assert.ok(check(rules(), outcome).some(({ text }) => text === "Your agent voted for Nike, and more people wanted Coca-Cola"));
  assert.deepEqual(
    check(rules(), { ...outcome, amount: 7, isRefused: true }).map(({ isKept }) => isKept),
    [false, false, true, false],
  );
});
