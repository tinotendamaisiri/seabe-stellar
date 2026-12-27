import assert from "node:assert/strict";
import { test } from "node:test";
import { citiesClockingOut, isZone, nextShift, secondsUntil } from "./clock";

const noonInLondon = new Date("2026-12-27T12:00:30Z");

test("counts down on the worker's own clock", () => {
  assert.equal(secondsUntil("17:00", "Europe/London", noonInLondon), 5 * 3600 - 30);
  assert.equal(secondsUntil("17:00", "America/New_York", noonInLondon), 10 * 3600 - 30);
});

test("a time that has passed comes again tomorrow", () => {
  assert.equal(secondsUntil("12:00", "Europe/London", noonInLondon), 86_400 - 30);
});

test("the job that ends first is next", () => {
  const shifts = [{ clockOut: "02:00" }, { clockOut: "15:30" }];
  assert.equal(nextShift(shifts, "Europe/London", noonInLondon).shift.clockOut, "15:30");
  assert.equal(nextShift(shifts, "Asia/Tokyo", noonInLondon).shift.clockOut, "02:00");
});

test("names only places where the day is ending", () => {
  const cities = citiesClockingOut(noonInLondon);
  assert.ok(cities.includes("Karachi"));
  assert.ok(!cities.includes("London"));
  assert.ok(!isZone("Nowhere/Else"));
});
