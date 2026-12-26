/** A day as 1,440 bits, one for each minute, the lowest bit of a byte first. */
export const BYTES = 180;

/** Every minute that any of them has. */
export function together(days: Uint8Array[]): Buffer {
  const all = Buffer.alloc(BYTES);
  for (const day of days) day.forEach((byte, i) => (all[i] |= byte));
  return all;
}

export const countMinutes = (day: Uint8Array) =>
  day.reduce((sum, byte) => sum + byte.toString(2).replaceAll("0", "").length, 0);
