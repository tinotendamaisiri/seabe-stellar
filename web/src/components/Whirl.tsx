"use client";

import { type CSSProperties, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  coursesFor,
  type Group,
  type Light,
  lightsFor,
  paintLights,
  paintStrings,
  restingHand,
  scatter,
  spotsOf,
  strandsOf,
  swing,
  whoIsAt,
} from "@/lib/whirl";

/** What someone reads who points at a person. */
export type Card = { name: string; money: string; wants: string; isSample: boolean };

type Props = { groups: Group[]; cards: Card[]; sum: string; about: string; mine: string };

/** Seconds until all strings are wound. */
const WINDING = 2.4;
/** How far beside a person a mouse or a finger still counts, in pixels. */
const NEAR = { mouse: 12, touch: 24 };

/** Everyone at the meeting scattered around the pool, their strings spiralling into it. */
export function Whirl({ groups, cards, sum, about, mine }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLCanvasElement>(null);
  const moving = useRef<HTMLCanvasElement>(null);
  const began = useRef(0);
  const hand = useRef(restingHand());
  /** They run on while the talk goes on. */
  const running = useRef<Light[]>([]);
  const [chosen, setChosen] = useState(-1);
  // The groups are new objects at every step of the talk, mostly with the same in them.
  const key = JSON.stringify(groups);
  const count = groups.reduce((sum, group) => sum + Math.max(1, group.count), 0);
  // People keep their place for the whole evening, whatever they say.
  const [lots, courses] = useMemo(() => [scatter(count), coursesFor(count)], [count]);
  const [spots, strands] = useMemo(() => {
    const spots = spotsOf(JSON.parse(key) as Group[], lots);
    return [spots, strandsOf(spots, courses)];
  }, [key, lots, courses]);

  useEffect(() => {
    const [strings, lights] = [still.current!.getContext("2d")!, moving.current!.getContext("2d")!];
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fresh = lightsFor(strands);
    if (running.current.length !== fresh.length) running.current = fresh;
    let [size, frame, before] = [0, 0, 0];
    let isStale = true;

    function draw(now: number) {
      began.current ||= now;
      // After a while in the background a tab goes on where it was.
      const passed = Math.min(0.033, (now - (before || now)) / 1000);
      before = now;
      const grown = isCalm ? 1 : 1 - (1 - Math.min(1, (now - began.current) / 1000 / WINDING)) ** 3;
      const isSwinging = !isCalm && swing(hand.current, passed);
      if (isStale || isSwinging || grown < 1) {
        paintStrings(strings, strands, spots, size, { grown, hand: hand.current, chosen });
        // One more picture follows the last movement, with everything back in its place.
        isStale = isSwinging || grown < 1;
      }
      lights.clearRect(0, 0, size, size);
      if (grown === 1) paintLights(lights, running.current, strands, size, passed, hand.current);
      if (!isCalm) frame = requestAnimationFrame(draw);
    }
    const fit = new ResizeObserver(([{ contentRect }]) => {
      const sharp = Math.min(2, devicePixelRatio);
      size = contentRect.width;
      isStale = true;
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
  }, [spots, strands, chosen]);

  function reach({ clientX, clientY, pointerType }: PointerEvent) {
    const { left, top, width } = box.current!.getBoundingClientRect();
    const [x, y] = [clientX - left, clientY - top];
    Object.assign(hand.current, { x, y, isDown: true });
    setChosen(whoIsAt(spots, x, y, width, pointerType === "mouse" ? NEAR.mouse : NEAR.touch));
  }
  function letGo({ pointerType, type }: PointerEvent) {
    hand.current.isDown = false;
    // A finger covers what it points at, so the card stays until the next touch.
    if (pointerType === "mouse" || type === "pointercancel") setChosen(-1);
  }

  const spot = spots[chosen];
  const card = spot && cards[spot.group];
  return (
    <div
      className="whirl"
      ref={box}
      role="img"
      aria-label={`${spots.length} people around a pool of ${sum}`}
      onPointerDown={reach}
      onPointerMove={reach}
      onPointerUp={(event) => event.pointerType !== "mouse" && letGo(event)}
      onPointerLeave={letGo}
      onPointerCancel={letGo}
    >
      <canvas ref={still} />
      <canvas ref={moving} />
      <p className="pool">
        <strong>{sum}</strong>
        <span style={{ fontSize: `${Math.min(3.4, 40 / Math.max(1, about.length))}cqw` }}>{about}</span>
      </p>
      <p className="mine">{mine}</p>
      {card && <PersonCard card={card} x={spot.far * Math.cos(spot.angle)} y={spot.far * Math.sin(spot.angle)} />}
    </div>
  );
}

/** Stands on the outer side of the person, or on a phone across the pool, so that it never covers either. */
function PersonCard({ card, x, y }: { card: Card; x: number; y: number }) {
  return (
    <div
      className={`person ${x < 0 ? "left" : "right"} ${y < 0 ? "high" : "low"}`}
      style={{ "--x": `${50 + 50 * x}%`, "--y": `${50 + 50 * y}%` } as CSSProperties}
    >
      <strong>
        {card.name}
        {card.isSample && <small> sample</small>}
      </strong>
      <span>{card.money}</span>
      {card.wants && <span>{card.wants}</span>}
    </div>
  );
}
