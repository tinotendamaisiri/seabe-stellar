"use client";

import { citiesClockingOut } from "@/lib/clock";
import type { AccountView } from "@/lib/types";
import { JOBS } from "./jobs";
import { useNow } from "./useNow";

const SHOW_MS = 5000;
const SOON = 3 * 3600;

type Line = { text: string; isDemo: boolean };

/** Always the same number for the same moment, job and city, so that it doesn't jump about. */
const demoNumber = (seed: string) =>
  12 + ([...seed].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 9973, 7) % 180);

/** Who really clocks out soon, by job and by country. */
function realLines(around: AccountView["around"]): string[] {
  const soon = around.filter((other) => other.seconds < SOON);
  if (soon.length === 0) return [];
  const countries = new Set(soon.map((other) => other.country));
  const people = soon.length === 1 ? "1 other person clocks out" : `${soon.length} others clock out`;
  const within = `${people} within three hours`;
  return [
    countries.size > 1 ? `${within}, in ${countries.size} countries` : within,
    ...soon.map(({ work, city, seconds }) => `${work} in ${city}, out in ${Math.ceil(seconds / 60)} min`),
  ];
}

/** One changing line about everyone else who is on their way home. */
export function Around({ around }: { around: AccountView["around"] }) {
  const now = useNow(SHOW_MS);
  if (!now) return <p className="around">&nbsp;</p>;
  const turn = Math.floor(now.getTime() / SHOW_MS);
  const cities = citiesClockingOut(now);
  const real = realLines(around);
  const pick = <T,>(list: T[], step: number) => list[(turn * step) % list.length];

  const demo = (): Line => {
    const jobs = pick(JOBS, 3).toLowerCase();
    // The city is where the day really ends now. Only the number is made up.
    const city = cities.length > 0 && turn % 4 !== 0 ? `in ${pick(cities, 7)}` : "all over the world";
    const count = demoNumber(`${now.getUTCHours()}${jobs}${city}`);
    return { text: `${count} ${jobs} are clocking out ${city}`, isDemo: true };
  };
  const isRealTurn = real.length > 0 && turn % 2 === 0;
  const { text, isDemo } = isRealTurn ? { text: real[(turn / 2) % real.length], isDemo: false } : demo();
  return (
    <p className="around" key={turn}>
      {text} {isDemo && <small className="tag">demo number</small>}
    </p>
  );
}
