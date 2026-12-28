import assert from "node:assert/strict";
import { test } from "node:test";
import { canMeet, distance, seat, TABLE_SIZE } from "./tables";
import type { Place, Reach } from "./types";

const at = (spot: string, block: string, city: string, country: string): Place => ({
  spot,
  block,
  city,
  country,
});
const guest = (name: string, place: Place, reach: Reach) => ({ name, place, reach });
const names = (tables: { name: string }[][]) => tables.map((t) => t.map((g) => g.name).sort()).sort();

const pump = at("Zuva", "2nd Street", "Harare", "Zimbabwe");
const cafe = at("Freshly Ground", "2nd Street", "Harare", "Zimbabwe");
const stall = at("", "Mbare Musika", "Harare", "Zimbabwe");
const bar = at("Bar Alegre", "Rua Augusta", "Lisbon", "Portugal");

test("knows how close two people work", () => {
  assert.equal(distance(pump, pump), 0);
  assert.equal(distance(pump, cafe), 1);
  assert.equal(distance(pump, stall), 2);
  assert.equal(distance(pump, bar), 3);
});

test("spelling and accents don't separate neighbours, but countries do", () => {
  assert.equal(distance(bar, at("bar alegre", "", "LISBON", "portugal")), 0);
  assert.equal(distance(at("", "", "São Paulo", "Brazil"), at("", "", "Sao Paulo", "Brazil")), 2);
  assert.equal(distance(at("", "", "Paris", "France"), at("", "", "Paris", "United States")), 3);
  assert.equal(distance(at("", "", "東京", "日本"), at("", "", "大阪", "日本")), 3);
});

test("nobody sits further from home than they agreed to", () => {
  const tables = seat([
    guest("Ana", pump, "counter"),
    guest("Ben", cafe, "world"),
    guest("Caro", bar, "world"),
    guest("Dan", stall, "city"),
  ]);
  // Ben could meet Dan or Caro, but Dan won't meet Caro. The nearer one wins.
  assert.deepEqual(names(tables), [["Ana"], ["Ben", "Dan"], ["Caro"]]);
});

test("people in different countries share a table when all of them want that", () => {
  const tables = seat([
    guest("Ana", pump, "world"),
    guest("Ben", cafe, "world"),
    guest("Caro", bar, "world"),
  ]);
  assert.deepEqual(names(tables), [["Ana", "Ben", "Caro"]]);
});

test("a table never gets too big", () => {
  const crowd = Array.from({ length: 20 }, (_, i) => guest(String(i), pump, "world"));
  const tables = seat(crowd);
  assert.ok(tables.every((t) => t.length <= TABLE_SIZE));
  assert.equal(tables.flat().length, 20);
});

test("an empty street has no tables", () => assert.deepEqual(seat([]), []));

test("two people meet only as far as both of them allow", () => {
  const at = (city: string, reach: Reach) => ({ place: { spot: "", block: "", city, country: "United States" }, reach });
  assert.equal(canMeet(at("Boston", "world"), at("New York", "world")), true);
  assert.equal(canMeet(at("Boston", "city"), at("New York", "world")), false);
  assert.equal(canMeet(at("Boston", "city"), at("Boston", "world")), true);
});
