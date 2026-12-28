"use client";

import Link from "next/link";
import { useState } from "react";
import { explorerAccount, shortWallet } from "@/lib/explorer";
import { feesFor, inWords } from "@/lib/fees";
import { showShares, showUsd } from "@/lib/money";
import { headsOf, leading } from "@/lib/tally";
import type { Line, Seat, Verdict } from "@/lib/types";
import { type Progress, Talk } from "./Meeting";
import { type Card, Strings } from "./Strings";
import { Trips } from "./Trips";

type Props = {
  me: string;
  progress: Progress;
  onLeave: () => void;
  isBusy: boolean;
  error: string;
};

/** What each one at the table said last. */
const latest = (lines: Line[]) => new Map(lines.map((line) => [line.who, line]));

/** The clock-out, as someone watches it: everyone around a pool, and what they want. */
export function Scene({ me, progress, onLeave, isBusy, error }: Props) {
  const { seats, lines, decisions, isDeciding, trips, bought, ending } = progress;
  // The companies race on for a moment after the count. The decision shows when they stop.
  const [hasStopped, setStopped] = useState(false);
  const verdict = hasStopped ? progress.verdict : undefined;
  const stands = latest(lines);
  const now = lines.at(-1);
  const talker = seats.find((seat) => seat.who === now?.who);
  const mine = decisions.find(({ who }) => who === me);
  const part = bought?.parts.find(({ who }) => who === me);
  const isOver = bought !== null || ending !== "";
  const nameOf = (seat: Seat) => (seat.who === me ? "You" : seat.name);

  return (
    <section className="night scene">
      <h1 aria-live="polite">{titleOf({ ...progress, verdict }, me)}</h1>
      {seats.length > 0 && <Stage me={me} progress={progress} stands={stands} onStop={setStopped} />}
      {!verdict && !isOver && (
        <div className="caption" aria-live="polite">
          {talker && now && (
            <blockquote key={lines.length}>
              <p>{now.text}</p>
              <footer>
                {talker.who === me ? "Your agent" : `Agent of ${talker.name}, ${talker.place.city}`}
              </footer>
            </blockquote>
          )}
          {isDeciding && <p className="working">Every agent decides alone…</p>}
        </div>
      )}

      {verdict && !ending && (
        <Reason verdict={verdict} dollars={mine?.amounts[verdict.share.id] ?? 0} />
      )}
      {(verdict || isOver) && <Trips trips={trips} me={me} />}
      {bought && (
        <div className="bought">
          <h2>{bought.share.name}</h2>
          {part ? (
            <p>
              Your {showUsd(part.amount)} is now invested in {bought.share.name}: {showShares(part.shares)} shares, on
              record for your Stellar wallet <a href={explorerAccount(me)}>{shortWallet(me)}</a>.
            </p>
          ) : (
            <p>The others bought it without you.</p>
          )}
          {part && <p className="fees">{inWords(feesFor(me, [{ bought, trips }]))}</p>}
          <a href={bought.url}>See the purchase on Stellar</a>
          {trips.some(({ who, landed }) => who === me && landed) && <Link href="/proof">See how your money got there</Link>}
          {bought.abroadUrl && bought.abroadUrl !== bought.url && (
            <a href={bought.abroadUrl}>See the other part of the purchase</a>
          )}
        </div>
      )}
      {(verdict || isOver) && mine?.ai && <p className="ai">Your agent ran on {mine.ai}.</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {isOver && lines.length > 0 && (
        <details className="transcript">
          <summary>Read what the agents said</summary>
          <Talk lines={lines} seats={seats} me={me} />
        </details>
      )}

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

function titleOf({ seats, speaking, lines, decisions, isDeciding, verdict, bought, ending }: Progress, me: string) {
  if (bought) return bought.parts.some((part) => part.who === me) ? "Done. It’s yours." : "Your money stays with you.";
  if (ending) return ending;
  if (verdict) {
    // "0-3 Month" must not break at its hyphen.
    return `The verdict: ${verdict.share.name.replaceAll("-", "\u2011")}`;
  }
  if (isDeciding || decisions.length > 0) return "Time to choose";
  if (lines.length > 0) return "The agents are brainstorming";
  if (speaking.size > 0) return "The agents are doing their homework";
  return seats.length > 0 ? "Everyone is here" : "Your agent is on its way";
}

/** Why the money goes where it goes. */
function Reason({ verdict: { share, people, all, checks }, dollars }: { verdict: Verdict; dollars: number }) {
  return (
    <div className="reason">
      <p>
        {share.name} has the most people behind it today: {people} of {all}.{" "}
        {dollars > 0 ? `That’s where your ${showUsd(dollars)} goes.` : "Your agent keeps your money out."}
      </p>
      {checks && (
        <>
          <h2>Your rules</h2>
          <ul>
            {checks.map(({ text, isKept }) => (
              <li key={text} className={isKept ? "" : "broken"}>
                {text}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

const SHORT: Record<string, string> = {
  "United States": "US",
  "United States of America": "US",
  "United Kingdom": "UK",
  "United Arab Emirates": "UAE",
};
const shortCountry = (country: string) => SHORT[country] ?? country;

type StageProps = {
  me: string;
  progress: Progress;
  stands: Map<string, Line>;
  onStop: (hasStopped: boolean) => void;
};

/** Everyone around the pool, where companies race by until most people have settled on one. */
function Stage({ me, progress, stands, onStop }: StageProps) {
  const { seats, speaking, verdict, bought, ending, lines, decisions, market } = progress;
  const lead = leading(seats, lines);
  const share = bought?.share ?? verdict?.share;
  const first = share?.id ?? lead?.share.id;
  const talking = verdict || bought ? undefined : lines.at(-1)?.who;

  /** What someone puts in, going by the last thing that is known. */
  const dollarsOf = ({ who, canSpend }: Seat) => {
    if (bought) return bought.parts.find((part) => part.who === who)?.amount ?? 0;
    const decision = decisions.find((d) => d.who === who);
    if (decision && first) return decision.amounts[first] ?? 0;
    return stands.get(who)?.upTo || canSpend;
  };
  const isSettled = Boolean(bought || verdict);
  const groups = seats.map((seat) => ({
    count: headsOf(seat),
    isMe: seat.who === me,
    isIn: isSettled ? dollarsOf(seat) > 0 : Boolean(first) && stands.get(seat.who)?.backs?.id === first,
    isTalking: speaking.has(seat.who) || talking === seat.who,
    country: shortCountry(seat.place.country),
    title: [seat.work.charAt(0).toUpperCase() + seat.work.slice(1), shortCountry(seat.place.country)].filter(Boolean).join(" in "),
  }));
  const cards = seats.map((seat): Card => {
    const [isMe, heads, dollars] = [seat.who === me, headsOf(seat), dollarsOf(seat)];
    const line = stands.get(seat.who);
    const wants = line?.backs ? `${line.backs.name}${line.wants ? `: ${line.wants}` : ""}` : "";
    const many = heads > 1 ? " together" : "";
    return {
      name: isMe ? "You" : `${heads > 1 ? `One of ${seat.name}` : seat.name}, ${seat.place.city}`,
      money: isSettled
        ? dollars > 0 ? `${showUsd(dollars)} in the pool${many}` : "Kept the money out"
        : `Up to ${showUsd(dollars)}${many}`,
      wants: wants && `${isMe ? "Your" : "Their"} agent ${isSettled ? "wanted" : "wants"} ${wants}`,
    };
  });
  const mine = seats.find((seat) => seat.who === me);
  // What the agents brought up comes by as often as all the rest together.
  const raised = new Set(lines.flatMap(({ backs }) => (backs ? [backs.id] : [])));
  const [ours, others] = [market.filter(({ id }) => raised.has(id)), market.filter(({ id }) => !raised.has(id))];
  const racing = decisions.length > 0 && ours.length > 1 ? [ours] : [ours, others].filter((list) => list.length > 0);

  return (
    <>
      <Strings
        groups={groups}
        cards={cards}
        racing={isSettled || ending ? undefined : racing}
        sum={showUsd(bought?.total ?? verdict?.total ?? 0)}
        about={share?.name ?? ""}
        onStop={onStop}
        mine={mine ? `You ${showUsd(dollarsOf(mine))}` : ""}
      />
    </>
  );
}
