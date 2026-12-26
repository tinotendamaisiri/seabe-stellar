import type { Share } from "./shelf";

/**
 * What this family has told us: an app to a share, or null for "nothing", by
 * `appKey`.
 */
export type Memory = Record<string, Share | null>;

/** It has to fit in a cookie. */
const LIMIT = 10;

export function remember(memory: Memory, key: string, share: Share | null): Memory {
  const { [key]: _, ...rest } = memory;
  return Object.fromEntries([...Object.entries(rest), [key, share]].slice(-LIMIT));
}
