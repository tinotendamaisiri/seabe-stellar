"use client";

import { useEffect, useMemo, useRef } from "react";
import { type Group, paintLights, paintStrings, spotsOf, strandsOf } from "@/lib/whirl";

type Props = { groups: Group[]; sum: string; about: string; mine: string };

/** Seconds until all strings are wound. */
const WINDING = 1.6;

/** Everyone at the meeting on one circle, their strings spiralling into the pool. */
export function Whirl({ groups, sum, about, mine }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLCanvasElement>(null);
  const moving = useRef<HTMLCanvasElement>(null);
  const began = useRef(0);
  // The groups are new objects at every step of the talk, mostly with the same in them.
  const key = JSON.stringify(groups);
  const [spots, strands] = useMemo(() => {
    const spots = spotsOf(JSON.parse(key) as Group[]);
    return [spots, strandsOf(spots)];
  }, [key]);

  useEffect(() => {
    const [strings, lights] = [still.current!.getContext("2d")!, moving.current!.getContext("2d")!];
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let [size, frame, wound] = [0, 0, -1];

    function draw(now: number) {
      began.current ||= now;
      const seconds = (now - began.current) / 1000;
      const grown = isCalm ? 1 : 1 - (1 - Math.min(1, seconds / WINDING)) ** 3;
      if (grown !== wound) paintStrings(strings, strands, spots, size, grown);
      wound = grown;
      lights.clearRect(0, 0, size, size);
      if (grown === 1) paintLights(lights, strands, size, seconds);
      if (!isCalm) frame = requestAnimationFrame(draw);
    }
    const fit = new ResizeObserver(([{ contentRect }]) => {
      const sharp = Math.min(2, devicePixelRatio);
      size = contentRect.width;
      wound = -1;
      for (const pen of [strings, lights]) {
        pen.canvas.width = pen.canvas.height = Math.round(size * sharp);
        pen.setTransform(sharp, 0, 0, sharp, 0, 0);
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    });
    fit.observe(box.current!);
    return () => {
      fit.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [spots, strands]);

  return (
    <div className="whirl" ref={box} role="img" aria-label={`${spots.length} people around a pool of ${sum}`}>
      <canvas ref={still} />
      <canvas ref={moving} />
      <p className="pool">
        <strong>{sum}</strong>
        <span style={{ fontSize: `${Math.min(3.4, 40 / Math.max(1, about.length))}cqw` }}>{about}</span>
      </p>
      <p className="mine">{mine}</p>
    </div>
  );
}
