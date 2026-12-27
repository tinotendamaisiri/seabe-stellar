import { useId } from "react";

type Seat = { who: string; name: string; isSample?: boolean };
type Props = {
  seats: Seat[];
  /** Who is thinking or speaking now. */
  speaking?: Set<string>;
  /** Who has put money in, once that is known. */
  isIn?: Set<string>;
  /** Up to three short lines on the table. */
  middle: string[];
  /** How far the pool has come, from 0 to 1. */
  fill: number;
};

const SIZE = 440;
const CENTER = SIZE / 2;
const RING = 160;
const PLATE = 92;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0])
    .join("")
    .toUpperCase();

/** The meeting seen from above. The pool in the middle fills with tips. */
export function Table({ seats, speaking, isIn, middle, fill }: Props) {
  const id = useId();
  const level = PLATE * 2 * Math.min(1, Math.max(0, fill));
  return (
    <svg className="table" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label="The agents’ table">
      <clipPath id={`${id}plate`}>
        <circle cx={CENTER} cy={CENTER} r={PLATE} />
      </clipPath>
      <clipPath id={`${id}pool`}>
        <rect x={0} width={SIZE} y={CENTER + PLATE - level} height={level} />
      </clipPath>
      <image className="halo" href="/ring-a.webp" x={CENTER - 126} y={CENTER - 126} width={252} height={252} />
      <circle className="plate" cx={CENTER} cy={CENTER} r={PLATE} />
      <rect
        className="pool"
        clipPath={`url(#${id}plate)`}
        x={CENTER - PLATE}
        width={PLATE * 2}
        y={CENTER + PLATE - level}
        height={level}
      />
      {/* Written twice, so that it reads both on the dark plate and on the pool. */}
      {["", "over"].map((over) => (
        <g key={over} clipPath={over ? `url(#${id}pool)` : undefined}>
          {middle.map((line, i) => (
            <text
              key={line}
              className={`${i === 0 ? "sum" : "about"} ${over}`}
              x={CENTER}
              y={CENTER + (i - (middle.length - 1) / 2) * 28}
              textAnchor="middle"
              dominantBaseline="central"
              aria-hidden={over !== ""}
              // A long name gets smaller letters, so that it stays on the plate.
              style={line.length > 22 ? { fontSize: Math.max(8, 280 / line.length) } : undefined}
            >
              {line}
            </text>
          ))}
        </g>
      ))}
      {seats.map(({ who, name, isSample }, i) => {
        const angle = (i / seats.length) * 2 * Math.PI - Math.PI / 2;
        const x = CENTER + RING * Math.cos(angle);
        const y = CENTER + RING * Math.sin(angle);
        const state = speaking?.has(who) ? "speaking" : isIn && !isIn.has(who) ? "out" : "";
        return (
          <g key={who} className={`seat ${state}`} transform={`translate(${x} ${y})`}>
            <circle r={30} />
            <text textAnchor="middle" dominantBaseline="central">
              {initials(name)}
            </text>
            <text className="name" y={45} textAnchor="middle">
              {name.length > 16 ? `${name.slice(0, 15)}…` : name}
            </text>
            {isSample && (
              <text className="name" y={60} textAnchor="middle">
                sample
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
