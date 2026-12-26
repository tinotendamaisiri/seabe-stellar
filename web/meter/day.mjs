/** Days and minutes in this computer's own time zone. */

export const dayOf = (at) => new Date(at).toLocaleDateString("en-CA");

export const startOf = (date) => new Date(`${date}T00:00:00`).getTime();

/** Noon, so that a clock change can't land on the wrong day. */
export function addDays(date, days) {
  const at = new Date(`${date}T12:00:00`);
  at.setDate(at.getDate() + days);
  return dayOf(at);
}

const MINUTES = 24 * 60;

/** Which minutes of a day a set of times covers for at least half of each. */
export function minutesOf(times, date) {
  const start = startOf(date);
  const seconds = new Float64Array(MINUTES);
  for (const { from, to } of times) {
    for (let at = Math.max(from, start); at < to; ) {
      const minute = Math.floor((at - start) / 60_000);
      // The next day, or the extra hour when the clocks go back.
      if (minute >= MINUTES) break;
      const next = Math.min(to, start + (minute + 1) * 60_000);
      seconds[minute] += (next - at) / 1000;
      at = next;
    }
  }
  const bits = Buffer.alloc(MINUTES / 8);
  seconds.forEach((s, m) => {
    if (s >= 30) bits[m >> 3] |= 1 << (m & 7);
  });
  return bits;
}

export const countOf = (bits) =>
  bits.reduce((sum, byte) => sum + byte.toString(2).replaceAll("0", "").length, 0);
