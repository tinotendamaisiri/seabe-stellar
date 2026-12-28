import assert from "node:assert/strict";
import { test } from "node:test";
import { refusal } from "./allowance";

const now = { at: 1_000_000_000, left: 4 };
const uses = (count: number, left: number | null = 4) => Array.from({ length: count }, () => ({ at: 0, left }));
const none = { account: [], visitor: [], site: [] };

test("a judge can clock out several times, and nobody without end", () => {
  assert.equal(refusal("clock-out", { account: uses(5), visitor: uses(5), site: uses(50) }, now), null);
  assert.match(refusal("clock-out", { ...none, account: uses(6) }, now)!, /enough meetings/);
  assert.match(refusal("clock-out", { ...none, visitor: uses(15) }, now)!, /your connection/);
  assert.match(refusal("clock-out", { ...none, site: uses(100) }, now)!, /AI time/);
});

test("the same clock-out can't start twice", () => {
  const last = [{ at: now.at - 60_000, left: 4 }];
  assert.match(refusal("clock-out", { ...none, account: last }, now)!, /still at the table/);
  assert.equal(refusal("account", { ...none, visitor: last }, now), null);
});

test("a day costs a dollar at most, going by what is left of the plan", () => {
  assert.equal(refusal("clock-out", { ...none, site: uses(3, 4.9) }, now), null);
  assert.match(refusal("clock-out", { ...none, site: uses(3, 5) }, now)!, /AI time/);
  assert.match(refusal("clock-out", none, { ...now, left: 0 })!, /AI time/);
  assert.equal(refusal("clock-out", { ...none, site: uses(3, null) }, { ...now, left: null }), null);
});
