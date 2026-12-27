"use client";

import { useEffect, useRef, useState } from "react";
import { showUsd } from "@/lib/money";
import type { Quote } from "@/lib/types";

type Props = {
  /** Lists of shares to race through, taking from each list in turn. Without any, the race is over. */
  racing?: Quote[][];
  sum: string;
  about: string;
  onStop: (hasStopped: boolean) => void;
};

/** Milliseconds each company stays while the agents think. */
const FAST = 85;
/** For those who asked their device for less movement. */
const CALM = 1500;
/** How it slows down before it stops. */
const BRAKING = [100, 120, 150, 190, 240, 310, 400, 520];

const anyOf = <T,>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];

/** The middle of the picture: companies with their price race by, and then it stops on the decision. */
export function Pool({ racing, sum, about, onStop }: Props) {
  const [shown, setShown] = useState<Quote>();
  const lists = useRef<Quote[][]>([]);
  const isRacing = Boolean(racing);
  useEffect(() => {
    if (racing) lists.current = racing;
  });

  useEffect(() => {
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let [timer, turn] = [0, 0];
    const stop = () => {
      setShown(undefined);
      onStop(true);
    };
    const step = () => {
      const isOver = !isRacing && (isCalm || turn >= BRAKING.length);
      if (isOver || (!isRacing && lists.current.length === 0)) return stop();
      const list = lists.current[turn % Math.max(1, lists.current.length)] ?? [];
      // The same company twice in a row would look like a stop.
      setShown((before) => anyOf(list.filter(({ id }) => id !== before?.id)) ?? before);
      timer = window.setTimeout(step, isRacing ? (isCalm ? CALM : FAST) : BRAKING[turn]);
      turn++;
    };
    if (isRacing) onStop(false);
    step();
    return () => clearTimeout(timer);
  }, [isRacing, onStop]);

  const [number, name] = shown ? [showUsd(shown.price), shown.name] : isRacing ? ["", ""] : [sum, about];
  return (
    <p className="pool">
      <strong>{number}</strong>
      <span style={{ fontSize: `${Math.min(3.4, Math.max(2.6, 40 / Math.max(1, name.length)))}cqmin` }}>{name}</span>
    </p>
  );
}
