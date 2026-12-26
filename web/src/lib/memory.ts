import known from "../known-shops.json";
import type { Ticker } from "./companies";
import type { Investigation } from "./investigator";

/** What one family has told us: shop name to ticker, or null for "none of these". */
export type Memory = Record<string, Ticker | null>;

/** Case, punctuation and till or branch numbers don't make a different shop. */
export const shopKey = (name: string) =>
  name
    .toUpperCase()
    .replace(/[^A-Z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export const recall = (memory: Memory, shop: string): Ticker | null | undefined =>
  memory[shopKey(shop)];

export const MEMORY_LIMIT = 40;

export function remember(memory: Memory, shop: string, ticker: Ticker | null): Memory {
  const { [shopKey(shop)]: _, ...rest } = memory;
  return Object.fromEntries([...Object.entries(rest), [shopKey(shop), ticker]].slice(-MEMORY_LIMIT));
}

/**
 * Shops the agent has already proven, each with its evidence. Built by
 * `npm run learn`; a family's own answer never goes in here. A branch name
 * after a known shop ("Chicken Inn Avondale") still counts as that shop.
 */
export function knownShop(shop: string): Investigation | undefined {
  const key = shopKey(shop);
  return Object.entries(known as Record<string, Investigation>).find(
    ([name]) => key === name || key.startsWith(`${name} `),
  )?.[1];
}
