import assert from "node:assert/strict";
import { test } from "node:test";
import { allowed, winner } from "./tally";
import type { Decision } from "./types";

const decided = (who: string, amounts: Record<string, number>): Decision => ({
  who,
  name: who,
  amounts,
  why: "",
});

test("the share with the most dollars wins", () => {
  const pool = winner([decided("ana", { KO: 2, VOO: 3 }), decided("ben", { KO: 4 })], 5);
  assert.equal(pool?.ticker, "KO");
  assert.equal(pool?.total, 6);
  assert.deepEqual(pool?.parts, [
    { who: "ana", amount: 2 },
    { who: "ben", amount: 4 },
  ]);
});

test("whoever wrote zero is not in it", () => {
  const pool = winner([decided("ana", { KO: 5 }), decided("ben", { KO: 0 })], 5);
  assert.deepEqual(pool?.parts, [{ who: "ana", amount: 5 }]);
});

test("too little money buys nothing", () => {
  assert.equal(winner([decided("ana", { KO: 2 }), decided("ben", { KO: 2.99 })], 5), null);
  assert.equal(winner([], 5), null);
});

test("with equal dollars, more people win", () => {
  const all = [decided("ana", { KO: 6, VOO: 3 }), decided("ben", { VOO: 3 })];
  assert.equal(winner(all, 5)?.ticker, "VOO");
});

test("cents add up without rounding errors", () => {
  const pool = winner([decided("ana", { KO: 0.1 }), decided("ben", { KO: 0.2 })], 0.3);
  assert.equal(pool?.total, 0.3);
});

test("an agent can't put in more than it has, or less than nothing", () => {
  assert.equal(allowed(50, 3.456), 3.45);
  assert.equal(allowed(-1, 3), 0);
  assert.equal(allowed(Number.NaN, 3), 0);
  assert.equal(allowed(Number.POSITIVE_INFINITY, 3), 0);
  assert.equal(allowed(2.5, 3), 2.5);
});
