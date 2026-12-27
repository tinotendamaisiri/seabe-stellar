"use client";

import type { CSSProperties } from "react";
import { showShares, showUsd } from "@/lib/money";
import type { Line, Seat, Verdict } from "@/lib/types";
import { SampleTag, type Progress } from "./Meeting";

const [WIDTH, HEIGHT] = [900, 620];
const CENTER = { x: WIDTH / 2, y: HEIGHT / 2 };
const [REACH_X, REACH_Y] = [330, 225];

type Props = {
  me: string;
  progress: Progress;
  onAnswer: (verdict: Verdict, isIn: boolean) => void;
  onLeave: () => void;
  isBusy: boolean;
  error: string;
};

/** What each one at the table said last. */
const latest = (lines: Line[]) => new Map(lines.map((line) => [line.who, line]));

/** The clock-out, as someone watches it: wallets around a pool, and what everyone wants. */
export function Scene({ me, progress, onAnswer, onLeave, isBusy, error }: Props) {
  const { seats, lines, decisions, isDeciding, verdict, bought, ending } = progress;
  const stands = latest(lines);
  const now = lines.at(-1);
  const talker = seats.find((seat) => seat.who === now?.who);
  const isOver = bought !== null || ending !== "";
  const nameOf = (seat: Seat) => (seat.who === me ? "You" : seat.name);

  return (
    <section className="night scene">
      <h1 aria-live="polite">{titleOf(progress, me)}</h1>
      {seats.length > 0 && <Stage me={me} progress={progress} stands={stands} />}
      {!verdict && !isOver && (
        <div className="caption" aria-live="polite">
          {talker && now && (
            <blockquote key={lines.length}>
              <p>{now.text}</p>
              <footer>
                {talker.who === me ? "Your agent" : `Agent of ${talker.name}, ${talker.place.city}`}
                {talker.isSample && <SampleTag />}
              </footer>
            </blockquote>
          )}
          {isDeciding && <p className="working">Every agent decides alone…</p>}
        </div>
      )}

      {verdict && !isOver && (
        <Question verdict={verdict} mine={lines.find((line) => line.who === me)} isBusy={isBusy} onAnswer={onAnswer} />
      )}
      {bought && (
        <div className="bought">
          <h2>{bought.share.name}</h2>
          <p>
            {bought.parts.some((part) => part.who === me)
              ? `You own ${showShares(bought.parts.find((part) => part.who === me)!.shares)} of it.`
              : "The others bought it without you."}
          </p>
          <a href={bought.url}>See the purchase on Stellar</a>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {stands.size > 0 && (
        <ul className="wants">
          {seats.map((seat) => {
            const line = stands.get(seat.who);
            if (!line) return null;
            const why = decisions.find((d) => d.who === seat.who)?.why;
            const isYou = seat.who === me;
            return (
              <li key={seat.who}>
                <h2>
                  {nameOf(seat)} {isYou || /^\d/.test(seat.name) ? "want" : "wants"}{" "}
                  <strong key={line.backs?.id}>{line.backs?.name ?? "to wait"}</strong>
                </h2>
                <p>
                  {!isYou && `${seat.place.city}: `}
                  {line.wants || line.text}
                  {seat.isSample && <SampleTag />}
                </p>
                {isOver && why && <p>{why}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {((isOver && !isBusy) || error) && <button onClick={onLeave}>Back to my code</button>}
    </section>
  );
}

function titleOf({ seats, speaking, lines, isDeciding, verdict, bought, ending, isBuying }: Progress, me: string) {
  if (bought) return bought.parts.some((part) => part.who === me) ? "Done. It’s yours." : "Your money stays with you.";
  if (ending) return ending;
  if (isBuying) return "Every agent is signing…";
  if (verdict) return `The verdict: ${verdict.share.name}`;
  if (isDeciding) return "Time to choose";
  if (lines.length > 0) return "The agents are brainstorming";
  if (speaking.size > 0) return "The agents are doing their homework";
  return seats.length > 0 ? "Everyone is here" : "Your agent is on its way";
}

function Question({ verdict, mine, isBusy, onAnswer }: {
  verdict: Verdict;
  mine?: Line;
  isBusy: boolean;
  onAnswer: Props["onAnswer"];
}) {
  const wanted = mine?.backs && mine.backs.id !== verdict.share.id ? mine.backs.name : "";
  return (
    <div className="question">
      <p>
        {wanted && `Your agent came for ${wanted}. `}
        The table puts in {showUsd(verdict.total)}, and {showUsd(verdict.mine)} of it is yours.{" "}
        {wanted ? "Fine with the compromise?" : "Are you in?"}
      </p>
      <div className="row">
        <button disabled={isBusy} onClick={() => onAnswer(verdict, true)}>
          Yes, I’m in
        </button>
        <button className="plain" disabled={isBusy} onClick={() => onAnswer(verdict, false)}>
          No, keep my money
        </button>
      </div>
    </div>
  );
}

/** Wallets around a pool. Dollars run to the middle from everyone who backs the leading share. */
function Stage({ me, progress, stands }: { me: string; progress: Progress; stands: Map<string, Line> }) {
  const { seats, speaking, verdict, bought, lines, decisions } = progress;
  const totals = new Map<string, { name: string; dollars: number }>();
  for (const { backs, upTo } of stands.values()) {
    if (!backs) continue;
    const sum = (totals.get(backs.id)?.dollars ?? 0) + upTo;
    totals.set(backs.id, { name: backs.name, dollars: sum });
  }
  const [lead] = [...totals].sort((a, b) => b[1].dollars - a[1].dollars);
  const share = bought?.share ?? verdict?.share;
  const leading = share?.id ?? lead?.[0];
  const total = bought?.total ?? verdict?.total ?? lead?.[1].dollars ?? 0;
  const name = share?.name ?? lead?.[1].name ?? "";
  const talking = lines.at(-1)?.who;

  return (
    <svg className="stage" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Wallets around the pool">
      <image className="halo" href="/ring-a.webp" x={CENTER.x - 170} y={CENTER.y - 170} width={340} height={340} />
      {seats.map((seat, i) => {
        const angle = (i / seats.length) * 2 * Math.PI + Math.PI / 2;
        const x = CENTER.x + REACH_X * Math.cos(angle);
        const y = CENTER.y + REACH_Y * Math.sin(angle);
        const line = stands.get(seat.who);
        const isPaying = bought
          ? bought.parts.some((part) => part.who === seat.who)
          : Boolean(line?.backs && line.backs.id === leading);
        const decided = leading && decisions.find((d) => d.who === seat.who)?.amounts[leading];
        const dollars = decided || (line?.backs ? line.upTo : seat.canSpend);
        const path = { "--x": `${CENTER.x - x}px`, "--y": `${CENTER.y - y}px` } as CSSProperties;
        const isTalking = speaking.has(seat.who) || (talking === seat.who && !verdict && !bought);
        return (
          <g key={seat.who} transform={`translate(${x} ${y})`} style={path}>
            <line className={isPaying ? "flow paying" : "flow"} x2={CENTER.x - x} y2={CENTER.y - y} />
            {isPaying &&
              !bought &&
              [0, 1, 2].map((coin) => (
                <g className="coin" key={coin} style={{ animationDelay: `${coin * 0.7}s` }}>
                  <circle r={11} />
                  <text textAnchor="middle" dominantBaseline="central">$</text>
                </g>
              ))}
            <Wallet seat={seat} isMe={seat.who === me} isTalking={isTalking} isAbove={y < CENTER.y - 50} dollars={dollars} />
          </g>
        );
      })}
      <circle className="plate" cx={CENTER.x} cy={CENTER.y} r={104} />
      <text className="sum" x={CENTER.x} y={CENTER.y - (name ? 12 : 0)} textAnchor="middle" dominantBaseline="central">
        {showUsd(total)}
      </text>
      <text
        className="about"
        x={CENTER.x}
        y={CENTER.y + 28}
        textAnchor="middle"
        // A long name gets smaller letters, so that it stays on the plate.
        style={{ fontSize: Math.min(17, 340 / Math.max(1, name.length)) }}
      >
        {name}
      </text>
    </svg>
  );
}

type WalletProps = { seat: Seat; isMe: boolean; isTalking: boolean; isAbove: boolean; dollars: number };

function Wallet({ seat, isMe, isTalking, isAbove, dollars }: WalletProps) {
  const label = isMe ? "You" : seat.name;
  return (
    <g className={`wallet${isMe ? " mine" : ""}${isTalking ? " talking" : ""}`}>
      <rect x={-54} y={-36} width={108} height={72} rx={16} />
      <path d="M-54 -14 H54" />
      <rect className="clasp" x={26} y={-4} width={34} height={22} rx={11} />
      <text x={-42} y={9} dominantBaseline="central">{showUsd(dollars)}</text>
      {/* The name stands on the far side of the pool, out of the way of the money. */}
      <text className="name" y={isAbove ? -50 : 58} textAnchor="middle">
        {label.length > 24 ? `${label.slice(0, 23)}…` : label}
        {seat.isSample && <tspan className="sample"> sample</tspan>}
      </text>
      {isTalking && (
        <g className="bubble" transform="translate(88 -34)">
          <rect x={-26} y={-16} width={52} height={30} rx={15} />
          {[-12, 0, 12].map((x, i) => (
            <circle key={x} cx={x} cy={-1} r={3.5} style={{ animationDelay: `${i * 0.18}s` }} />
          ))}
        </g>
      )}
    </g>
  );
}
