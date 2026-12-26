/**
 * Companies the test broker sells: all listed on the Victoria Falls Stock
 * Exchange and priced in US dollars. Prices are the closes of 24 Dec 2026 from
 * https://africanfinancials.com/victoria-falls-stock-exchange-share-prices/
 */
export const COMPANIES = {
  SIM: { name: "Simbisa Brands", does: "fast food restaurants", price: 0.5525 },
  INN: { name: "Innscor Africa", does: "food manufacturing", price: 1.4195 },
  AXIA: { name: "Axia Corporation", does: "furniture, appliances and car parts", price: 0.1735 },
  FCA: { name: "First Capital Bank", does: "banking", price: 0.158 },
  SCIL: { name: "Seed Co International", does: "seeds for farmers", price: 0.3848 },
  TSL: { name: "TSL", does: "farm supplies and logistics", price: 0.2056 },
} as const;

export type Ticker = keyof typeof COMPANIES;
export const TICKERS = Object.keys(COMPANIES) as Ticker[];
export const isTicker = (value: unknown): value is Ticker =>
  typeof value === "string" && Object.hasOwn(COMPANIES, value);
