/** Today's exchange rates, from https://www.exchangerate-api.com */
const RATES = "https://open.er-api.com/v6/latest/USD";

/** Dollars for an amount in any currency, or null if there is no rate for it. */
export async function toDollars(amount: number, currency: string): Promise<number | null> {
  if (currency === "USD") return amount;
  const response = await fetch(RATES, { next: { revalidate: 3600 } });
  if (!response.ok) throw new Error(`Exchange rates: ${response.status}`);
  const { rates } = (await response.json()) as { rates: Record<string, number> };
  const rate = Object.hasOwn(rates, currency) ? rates[currency] : 0;
  return rate > 0 ? amount / rate : null;
}
