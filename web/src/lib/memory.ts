import type { Share } from "./shelf";

/**
 * What this family has told us: a shop to a share, or null for "nothing". The
 * app remembers nothing else, so every other shop is investigated afresh.
 */
export type Memory = Record<string, Share | null>;

/** Case, punctuation and till or branch numbers don't make a different shop. */
export const shopKey = (shop: string, place = "") =>
  `${shop} ${place}`
    .toUpperCase()
    .replace(/[^\p{L} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** It has to fit in a cookie. */
const LIMIT = 10;

export function remember(memory: Memory, key: string, share: Share | null): Memory {
  const { [key]: _, ...rest } = memory;
  return Object.fromEntries([...Object.entries(rest), [key, share]].slice(-LIMIT));
}
