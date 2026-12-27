/** Tips to offer, in the client's own money: round amounts worth roughly these dollars. */
const OFFERS = [0.5, 1, 2, 5];

/** The nearest amount that a person would really hand over, such as 20 or 500. */
export function roundLikeCash(amount: number): number {
  const power = 10 ** Math.floor(Math.log10(amount));
  const steps = [1, 2, 5, 10].map((step) => step * power);
  return steps.reduce((best, step) =>
    Math.abs(Math.log(step / amount)) < Math.abs(Math.log(best / amount)) ? step : best,
  );
}

export const offers = (rate: number) => [...new Set(OFFERS.map((usd) => roundLikeCash(usd * rate)))];
