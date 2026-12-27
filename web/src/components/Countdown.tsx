"use client";

import { useEffect, useRef } from "react";
import { nextShift } from "@/lib/clock";
import type { Shift } from "@/lib/types";
import { useNow } from "./useNow";

type Props = {
  shifts: Shift[];
  zone: string;
  /** Called with the job whose time has come, once, if the page is open then. */
  onEnd: (job: string) => void;
};

/** More than this between two ticks means the phone was asleep. */
const JUMP = 60;

/** Counts down to the job that ends first. */
export function Countdown({ shifts, zone, onEnd }: Props) {
  const now = useNow(1000);
  const next = now && nextShift(shifts, zone, now);
  const last = useRef<{ job: string; seconds: number }>(undefined);
  const [job, seconds] = [next?.shift.work, next?.seconds];
  useEffect(() => {
    if (job === undefined || seconds === undefined) return;
    const before = last.current;
    last.current = { job, seconds };
    if (before && before.seconds < JUMP && seconds > before.seconds) onEnd(before.job);
  }, [job, seconds, onEnd]);

  if (!next) return <p className="countdown" aria-hidden="true">&nbsp;</p>;
  const two = (value: number) => String(value).padStart(2, "0");
  const h = Math.floor(next.seconds / 3600);
  const m = Math.floor((next.seconds % 3600) / 60);
  return (
    <div>
      <small>{next.shift.work}, clocking out in</small>
      <p className="countdown" role="timer">
        {h}:{two(m)}:{two(next.seconds % 60)}
      </p>
    </div>
  );
}
