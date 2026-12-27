/** Daily exchange rates for about 160 currencies, from https://www.exchangerate-api.com */
export async function dollarRates(): Promise<Record<string, number>> {
  try {
    const response = await fetch("https://open.er-api.com/v6/latest/USD", {
      next: { revalidate: 3600 },
    });
    if (!response.ok) return {};
    const { rates } = (await response.json()) as { rates?: Record<string, number> };
    return rates ?? {};
  } catch {
    // Everything still works in dollars.
    return {};
  }
}
