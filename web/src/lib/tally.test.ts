import assert from "node:assert/strict";
import { test } from "node:test";
import { allowed, headsOf, winner } from "./tally";
import type { Decision } from "./types";

const decided = (who: string, vote: string, amounts: Record<string, number>, heads = 1): Decision => ({
  ...{ who, vote, amounts, heads },
  name: who,
  why: "",
});

test("the share most people want wins, whoever has more dollars", () => {
  const pool = winner(
    [
      decided("ana", "KO", { KO: 2, VOO: 2 }),
      decided("ben", "KO", { KO: 1, VOO: 1 }),
      decided("cy", "VOO", { KO: 14, VOO: 14 }),
    ],
    5,
  );
  assert.equal(pool?.ticker, "KO");
  assert.equal(pool?.people, 2);
  assert.equal(pool?.total, 17);
  assert.deepEqual(pool?.parts, [
    { who: "ana", amount: 2 },
    { who: "ben", amount: 1 },
    { who: "cy", amount: 14 },
  ]);
});

test("an agent that speaks for a group counts for everyone in it", () => {
  const all = [decided("ana", "KO", { KO: 3, VOO: 3 }), decided("maids", "VOO", { KO: 3, VOO: 3 }, 42)];
  const pool = winner(all, 5);
  assert.equal(pool?.ticker, "VOO");
  assert.equal(pool?.people, 42);
});

test("nobody's money goes into a share they refuse", () => {
  const pool = winner([decided("ana", "KO", { KO: 5 }), decided("ben", "KO", { KO: 5 }), decided("cy", "VOO", { VOO: 5 })], 5);
  assert.deepEqual(pool?.parts.map(({ who }) => who), ["ana", "ben"]);
});

test("whoever keeps their money out is not in it and has no vote", () => {
  const pool = winner([decided("ana", "KO", { KO: 5, VOO: 5 }), decided("ben", "VOO", { KO: 0, VOO: 0 }, 9)], 5);
  assert.equal(pool?.ticker, "KO");
  assert.deepEqual(pool?.parts, [{ who: "ana", amount: 5 }]);
});

test("too little money buys nothing", () => {
  assert.equal(winner([decided("ana", "KO", { KO: 2 }), decided("ben", "KO", { KO: 2.99 })], 5), null);
  assert.equal(winner([], 5), null);
});

test("with equally many people, more dollars win", () => {
  const all = [decided("ana", "KO", { KO: 5 }), decided("ben", "VOO", { VOO: 6 })];
  assert.equal(winner(all, 5)?.ticker, "VOO");
});

test("cents add up without rounding errors", () => {
  const pool = winner([decided("ana", "KO", { KO: 0.1 }), decided("ben", "KO", { KO: 0.2 })], 0.3);
  assert.equal(pool?.total, 0.3);
});

test("an agent can't put in more than it has, or less than nothing", () => {
  assert.equal(allowed(50, 3.456), 3.45);
  assert.equal(allowed(-1, 3), 0);
  assert.equal(allowed(Number.NaN, 3), 0);
  assert.equal(allowed(Number.POSITIVE_INFINITY, 3), 0);
  assert.equal(allowed(2.5, 3), 2.5);
});

test("only a sample group counts as many", () => {
  assert.equal(headsOf({ name: "42 hotel maids", isSample: true }), 42);
  assert.equal(headsOf({ name: "50 Cent" }), 1);
  assert.equal(headsOf({ name: "Ana", isSample: true }), 1);
});
