import assert from "node:assert/strict";
import { test } from "node:test";
import { readPast, yahooName } from "./market";

const NOW = Date.parse("2026-12-27T17:00:00Z");
const seconds = (day: string) => Date.parse(`${day}T18:00:00Z`) / 1000;

const chart = (meta: object, closes: [string, number | null][] = [], dividends = {}) => ({
  meta: {
    symbol: "KO",
    currency: "USD",
    regularMarketPrice: 90,
    regularMarketTime: seconds("2026-12-24"),
    longName: "The Coca-Cola Company",
    ...meta,
  },
  timestamp: closes.map(([day]) => seconds(day)),
  events: { dividends },
  indicators: { quote: [{ close: closes.map(([, close]) => close) }] },
});

test("shares on every exchange get the name Yahoo uses", () => {
  assert.equal(yahooName("BRK.B", "XNYS"), "BRK-B");
  assert.equal(yahooName("TLT"), "TLT");
  assert.equal(yahooName("941", "XHKG"), "0941.HK");
  assert.equal(yahooName("7203", "XTKS"), "7203.T");
  assert.equal(yahooName("HEIAA", "XAMS"), "HEIA.AS");
});

test("the past is worked out from the weekly prices", () => {
  const closes: [string, number | null][] = [
    ["2025-01-10", 100],
    ["2025-06-10", 50],
    ["2025-12-20", 60],
    ["2026-05-01", null],
    ["2026-12-24", 90],
  ];
  const dividends = {
    a: { amount: 9, date: seconds("2025-02-01") },
    b: { amount: 1.8, date: seconds("2026-06-01") },
  };
  assert.deepEqual(readPast(chart({}, closes, dividends), "Coca-Cola", {}, NOW), {
    price: 90,
    day: "2026-12-24",
    pastYear: 50,
    worstFall: -50,
    dividends: 2,
  });
});

test("prices in other money become dollars, and London's pence become pounds first", () => {
  const rates = { JPY: 150, GBP: 0.75 };
  const price = (meta: object) => readPast(chart(meta), "Coca-Cola", rates, NOW)?.price;
  assert.equal(price({ currency: "JPY", regularMarketPrice: 3000 }), 20);
  assert.equal(price({ currency: "GBp", regularMarketPrice: 1500 }), 20);
  assert.equal(price({ currency: "KRW" }), undefined);
});

test("an old price or another company's price counts for nothing", () => {
  assert.equal(readPast(chart({ regularMarketTime: seconds("2026-12-10") }), "Coca-Cola", {}, NOW), null);
  assert.equal(readPast(chart({ longName: "Kohl's Corporation" }), "Coca-Cola", {}, NOW), null);
});

test("a short name still finds its fund", () => {
  const spy = chart({ symbol: "SPY", longName: "State Street SPDR S&P 500 ETF Trust" });
  assert.equal(readPast(spy, "SP500", {}, NOW)?.price, 90);
});
