import type { Shift } from "./types";

const DAY = 86_400;

/** Seconds since midnight on the clocks of a time zone. */
function clockIn(zone: string, now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    ...{ timeZone: zone, hourCycle: "h23" },
    ...{ hour: "2-digit", minute: "2-digit", second: "2-digit" },
  }).formatToParts(now);
  const [h, m, s] = ["hour", "minute", "second"].map((type) => Number(parts.find((p) => p.type === type)!.value));
  return h * 3600 + m * 60 + s;
}

/** Seconds until a clock in that time zone next shows this time, such as "17:30". */
export function secondsUntil(time: string, zone: string, now = new Date()): number {
  const [h, m] = time.split(":").map(Number);
  return (h * 3600 + m * 60 - clockIn(zone, now) + DAY) % DAY;
}

/** The job that ends first from now on. */
export function nextShift<T extends Pick<Shift, "clockOut">>(shifts: T[], zone: string, now = new Date()) {
  return shifts
    .map((shift) => ({ shift, seconds: secondsUntil(shift.clockOut, zone, now) }))
    .sort((a, b) => a.seconds - b.seconds)[0];
}

/** Seconds since the last of these jobs ended. */
export const secondsSince = (shifts: Pick<Shift, "clockOut">[], zone: string, now = new Date()): number =>
  Math.min(...shifts.map(({ clockOut }) => DAY - secondsUntil(clockOut, zone, now)));

export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Real cities where the working day is ending right now, by their own clocks. */
export function citiesClockingOut(now = new Date()): string[] {
  const isEnding = (zone: string) => {
    const hour = clockIn(zone, now) / 3600;
    return (hour >= 16 && hour < 19) || hour >= 22;
  };
  return Intl.supportedValuesOf("timeZone")
    .filter((zone) => /^(Africa|America|Asia|Australia|Europe|Pacific)\/[^/]+$/.test(zone) && isEnding(zone))
    .map((zone) => zone.split("/")[1].replaceAll("_", " "));
}
