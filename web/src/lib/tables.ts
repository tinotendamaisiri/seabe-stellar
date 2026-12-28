import { type Place, type Reach, REACHES } from "./types";

/** More agents than this can't have one conversation. */
export const TABLE_SIZE = 8;
/** With fewer others than this, sample workers take seats too, so that there is a real talk. */
export const LIVELY = 3;

/** As many others as come from other groups, when someone's own group has too few. */
export const COMPANY = 4;

type Guest = { place: Place; reach: Reach };

const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const same = (a: string, b: string) => plain(a) !== "" && plain(a) === plain(b);

/** How close two people work, as a position in `REACHES`. */
export function distance(a: Place, b: Place): number {
  if (!same(a.city, b.city) || !same(a.country, b.country)) return REACHES.indexOf("world");
  if (same(a.spot, b.spot)) return REACHES.indexOf("counter");
  return REACHES.indexOf(same(a.block, b.block) ? "block" : "city");
}

/** How far a table would stretch, or null if someone at it wouldn't go that far. */
function stretch(table: Guest[]): number | null {
  let widest = 0;
  for (const [i, a] of table.entries()) {
    for (const b of table.slice(i + 1)) {
      const apart = distance(a.place, b.place);
      if (apart > REACHES.indexOf(a.reach) || apart > REACHES.indexOf(b.reach)) return null;
      widest = Math.max(widest, apart);
    }
  }
  return widest;
}

/** Whether these two may meet, as far as both of them allow. */
export const canMeet = (a: Guest, b: Guest): boolean => stretch([a, b]) !== null;

/**
 * Decides whose agents sit together. Neighbours find each other first, and
 * people far apart share a table only if everyone at it agreed to that. A table
 * of one means there was nobody to meet.
 */
export function seat<T extends Guest>(guests: T[]): T[][] {
  const tables = guests.map((guest) => [guest]);
  for (;;) {
    let best: { a: number; b: number; apart: number } | undefined;
    for (let a = 0; a < tables.length; a++) {
      for (let b = a + 1; b < tables.length; b++) {
        if (tables[a].length + tables[b].length > TABLE_SIZE) continue;
        const apart = stretch([...tables[a], ...tables[b]]);
        if (apart !== null && (!best || apart < best.apart)) best = { a, b, apart };
      }
    }
    if (!best) return tables;
    tables[best.a].push(...tables.splice(best.b, 1)[0]);
  }
}
