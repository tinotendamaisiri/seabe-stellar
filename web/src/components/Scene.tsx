"use client";

import { showShares, showUsd } from "@/lib/money";
import type { Line, Seat, Verdict } from "@/lib/types";
import type { Progress } from "./Meeting";
import { type Card, Strings } from "./Strings";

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

/** The clock-out, as someone watches it: everyone around a pool, and what they want. */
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
              </footer>
            </blockquote>
          )}
          {isDeciding && <p className="working">Every agent decides alone…</p>}
        </div>
      )}

      {verdict && !isOver && (
        <Question verdict={verdict} mine={lines.filter((line) => line.who === me)} isBusy={isBusy} onAnswer={onAnswer} />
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
  /** All that their own agent said, first to last. */
  mine: Line[];
  isBusy: boolean;
  onAnswer: Props["onAnswer"];
}) {
  const others = mine.flatMap(({ backs }) => (backs && backs.id !== verdict.share.id ? [backs.name] : []));
  // An agent can come for one share and be won over for another during the talk.
  const isWonOver = mine.at(-1)?.backs?.id === verdict.share.id;
  const wanted = isWonOver ? others[0] : others.at(-1);
  return (
    <div className="question">
      <p>
        {wanted &&
          (isWonOver
            ? `Your agent came for ${wanted} and moved to ${verdict.share.name}. `
            : `Your agent wanted ${wanted}. `)}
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

const SHORT: Record<string, string> = {
  "United States": "US",
  "United States of America": "US",
  "United Kingdom": "UK",
  "United Arab Emirates": "UAE",
};
const shortCountry = (country: string) => SHORT[country] ?? country;

/** How many people an agent speaks for. The name of a sample group starts with it: "42 hotel maids". */
const headsOf = (seat: Seat) => (seat.isSample && Number.parseInt(seat.name, 10)) || 1;

/** Everyone around the pool, with what the leading share has so far. */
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
  const talking = verdict || bought ? undefined : lines.at(-1)?.who;
  const samples = seats.filter((seat) => seat.isSample).map((seat) => seat.name);

  /** What someone puts in, going by the last thing that is known. */
  const dollarsOf = ({ who, canSpend }: Seat) => {
    if (bought) return bought.parts.find((part) => part.who === who)?.amount ?? 0;
    const decision = decisions.find((d) => d.who === who);
    if (decision && leading) return decision.amounts[leading] ?? 0;
    return stands.get(who)?.upTo || canSpend;
  };
  const isSettled = Boolean(bought || verdict);
  const groups = seats.map((seat) => ({
    count: headsOf(seat),
    isMe: seat.who === me,
    isIn: isSettled ? dollarsOf(seat) > 0 : Boolean(leading) && stands.get(seat.who)?.backs?.id === leading,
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
      isSample: Boolean(seat.isSample),
    };
  });
  const mine = seats.find((seat) => seat.who === me);

  return (
    <>
      <Strings
        groups={groups}
        cards={cards}
        sum={showUsd(bought?.total ?? verdict?.total ?? lead?.[1].dollars ?? 0)}
        about={share?.name ?? lead?.[1].name ?? ""}
        mine={mine ? `You ${showUsd(dollarsOf(mine))}` : ""}
      />
      {samples.length > 0 && <small className="samples">Sample people: {samples.join(", ")}</small>}
    </>
  );
}
