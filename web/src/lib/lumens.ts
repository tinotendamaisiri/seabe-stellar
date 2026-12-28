import { coinPrice } from "./market";

/** What Stellar charged, at the price of its coin now. Undefined if nobody can tell the price. */
export const inDollars = (lumens: number): Promise<number | undefined> =>
  lumens === 0 ? Promise.resolve(0) : coinPrice("XLM").then((price) => lumens * price, () => undefined);
