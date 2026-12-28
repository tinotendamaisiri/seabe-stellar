import assert from "node:assert/strict";
import { test } from "node:test";
import { freshAbroad, legs, spendable, spentWith, split } from "./purse";
import { atLeast } from "./tally";
import type { Rules } from "./types";

const rules = (more: Partial<Rules> = {}): Rules => ({
  ...{ invest: "all", above: 0, dailyMax: 5, buy: "agent", companies: "", never: [], neverCompanies: "" },
  ...more,
});

test("one daily limit holds for tips from here and abroad together", () => {
  assert.equal(spendable({ rules: rules() }, {}, { home: 4, left: 5, abroad: 4 }), 5);
  const spent = spentWith({}, 4.5);
  assert.equal(spendable({ rules: rules() }, { spent }, { home: 4, left: 5, abroad: 4 }), 0.5);
  assert.equal(spendable({ rules: rules() }, { spent: { day: "2020-01-01", dollars: 5 } }, { home: 1, left: 5, abroad: 1 }), 2);
  assert.equal(spendable({ rules: rules({ invest: "half" }) }, {}, { home: 1, left: 5, abroad: 3 }), 2);
  assert.equal(spendable({}, {}, { home: 3, left: 2, abroad: 0 }), 2);
});

test("money that a meeting dealt with isn't new again", () => {
  assert.equal(freshAbroad({ total: 1.5, here: 0, there: [] }, { kept: 1 }), 0.5);
  assert.equal(freshAbroad({ total: 1, here: 0, there: [] }, { kept: 2 }), 0);
});

test("dollars that already arrived are used before more set out", () => {
  assert.deepEqual(split(3, 1), { fromHome: 1, fromAbroad: 2 });
  const purse = {
    total: 3.2,
    here: 0.2,
    there: [{ id: "arc" as const, dollars: 2 }, { id: "sepolia" as const, dollars: 1 }],
  };
  assert.deepEqual(legs(0.2, purse), []);
  assert.deepEqual(legs(2.5, purse), [{ id: "arc", dollars: 2 }, { id: "sepolia", dollars: 0.3 }]);
});

test("an agent stays out when the minimum is above its person's limit", () => {
  const decision = { who: "A", name: "Ana", amounts: { NKE: 0.5 }, why: "Good shoes." };
  const held = atLeast(decision, 0.75, 0.5);
  assert.deepEqual(held.amounts, {});
  assert.match(held.why, /\$0\.75.*\$0\.50/);
  assert.deepEqual(atLeast({ ...decision, amounts: { NKE: 0.75 } }, 0.75, 1).amounts, { NKE: 0.75 });
});
