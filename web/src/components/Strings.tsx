"use client";

import { type ComponentProps, type CSSProperties, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  arrange,
  drawLots,
  type Group,
  type Light,
  lightsFor,
  paintLights,
  paintPeople,
  paintStrings,
  type Picture,
  restingHand,
  sway,
  swing,
  whoIsAt,
} from "@/lib/strings";
import { Pool } from "./Pool";

/** What someone reads who points at a person. */
export type Card = { name: string; money: string; wants: string; isSample: boolean };

type Props = ComponentProps<typeof Pool> & { groups: Group[]; cards: Card[]; mine: string };

/** Seconds until all strings are wound. */
const WINDING = 2.4;
/** How far beside a person a mouse or a finger still counts, in pixels. */
const NEAR = { mouse: 12, touch: 24 };

/** Everyone at the meeting scattered around the pool, each on a loose string of their own. */
export function Strings({ groups, cards, racing, sum, about, onStop, mine }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picture = useRef<Picture>(null);
  const began = useRef(0);
  const hand = useRef(restingHand());
  /** They run on while the talk goes on. */
  const lights = useRef<Light[]>([]);
  const [chosen, setChosen] = useState(-1);
  // The groups are new objects at every step of the talk, mostly with the same in them.
  const key = JSON.stringify(groups);
  const count = groups.reduce((sum, group) => sum + Math.max(1, group.count), 0);
  // People keep their place for the whole evening, whatever they say.
  const lots = useMemo(() => drawLots(count), [count]);

  useEffect(() => {
    const pen = canvas.current!.getContext("2d")!;
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let [frame, before, sharp] = [0, 0, 1];

    function draw(now: number) {
      const scene = picture.current!;
      began.current ||= now;
      const seconds = isCalm ? 0 : (now - began.current) / 1000;
      // After a while in the background a tab goes on where it was.
      const passed = Math.min(0.033, (now - (before || now)) / 1000);
      before = now;
      const grown = isCalm ? 1 : 1 - (1 - Math.min(1, seconds / WINDING)) ** 3;
      if (!isCalm) swing(hand.current, passed);
      const points = sway(scene, hand.current, seconds);
      pen.setTransform(sharp, 0, 0, sharp, 0, 0);
      pen.clearRect(0, 0, scene.width, scene.height);
      paintStrings(pen, scene, points, grown, chosen);
      if (grown === 1) paintLights(pen, lights.current, scene, points, passed);
      paintPeople(pen, scene, chosen);
      if (!isCalm) frame = requestAnimationFrame(draw);
    }
    const fit = new ResizeObserver(([{ contentRect: { width, height } }]) => {
      sharp = Math.min(2, devicePixelRatio);
      const [wide, tall] = [Math.round(width * sharp), Math.round(height * sharp)];
      // A canvas goes blank when it is measured again, which would flash each time someone speaks.
      if (pen.canvas.width !== wide || pen.canvas.height !== tall) Object.assign(pen.canvas, { width: wide, height: tall });
      picture.current = arrange(JSON.parse(key) as Group[], lots, { width, height }, pen);
      const fresh = lightsFor(picture.current);
      if (lights.current.length !== fresh.length) lights.current = fresh;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    });
    fit.observe(box.current!);
    return () => {
      fit.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [key, lots, chosen]);

  function reach({ clientX, clientY, pointerType }: PointerEvent) {
    if (!picture.current) return;
    const { left, top } = box.current!.getBoundingClientRect();
    const [x, y] = [clientX - left, clientY - top];
    Object.assign(hand.current, { x, y, isDown: true });
    setChosen(whoIsAt(picture.current, x, y, pointerType === "mouse" ? NEAR.mouse : NEAR.touch));
  }
  function letGo({ pointerType, type }: PointerEvent) {
    hand.current.isDown = false;
    // A finger covers what it points at, so the card stays until the next touch.
    if (pointerType === "mouse" || type === "pointercancel") setChosen(-1);
  }

  const person = chosen >= 0 ? picture.current?.people[chosen] : undefined;
  const card = person && cards[person.group];
  return (
    <div
      className="strings"
      ref={box}
      role="img"
      aria-label={racing ? `${count} people around a pool` : `${count} people around a pool of ${sum}`}
      onPointerDown={reach}
      onPointerMove={reach}
      onPointerUp={(event) => event.pointerType !== "mouse" && letGo(event)}
      onPointerLeave={letGo}
      onPointerCancel={letGo}
    >
      <canvas ref={canvas} />
      <Pool racing={racing} sum={sum} about={about} onStop={onStop} />
      <p className="mine">{mine}</p>
      {card && <PersonCard card={card} at={person.at} size={picture.current!} />}
    </div>
  );
}

/** Stands on the outer side of the person, or on a phone across the pool, so that it never covers either. */
function PersonCard({ card, at: [x, y], size }: { card: Card; at: [number, number]; size: Picture }) {
  return (
    <div
      className={`person ${x < size.width / 2 ? "left" : "right"} ${y < size.height / 2 ? "high" : "low"}`}
      style={{ "--x": `${x}px`, "--y": `${y}px` } as CSSProperties}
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
