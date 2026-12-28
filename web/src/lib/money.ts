/** Test dollars have 7 decimals; shares are counted in millionths. */
export const USD_UNIT = 10_000_000;
export const SHARE_UNIT = 1_000_000;

export const usd = (dollars: number) => BigInt(Math.round(dollars * USD_UNIT));
export const fromUsd = (units: bigint) => Number(units) / USD_UNIT;
export const toShares = (shares: number) => BigInt(Math.round(shares * SHARE_UNIT));
export const fromShares = (units: bigint) => Number(units) / SHARE_UNIT;
/** Whole cents, never more than was given. */
export const cents = (dollars: number) => Math.floor(dollars * 100 + 1e-6) / 100;

export const showUsd = (dollars: number) =>
  dollars.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** The same dollars in someone's own money, or "" if we have no rate for it. */
export function showLocal(dollars: number, currency: string, rates: Record<string, number>): string {
  const rate = rates[currency];
  if (!rate || currency === "USD") return "";
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: dollars * rate >= 100 ? 0 : undefined,
  }).format(dollars * rate);
}

export const showShares = (shares: number) =>
  shares.toLocaleString("en-US", { maximumFractionDigits: 6 });

export const countOf = (count: number, one: string, many: string) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
