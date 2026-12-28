"use client";

import { useEffect, useState } from "react";
import deployment from "@/deployment.json";
import { explorerContract } from "@/lib/explorer";
import { showShares, showUsd } from "@/lib/money";
import type { Bought, Decision, Line, MeetingView, Minutes, Quote, Seat, Step, Trip, Verdict } from "@/lib/types";
import { leading } from "@/lib/tally";
import { Table } from "./Table";
import { Trips } from "./Trips";

/** A meeting as far as it has come. */
export type Progress = {
  id: string;
  title: string;
  seats: Seat[];
  minimum: number;
  lines: Line[];
  speaking: Set<string>;
  isDeciding: boolean;
  decisions: Decision[];
  /** Shares with their price: the most traded ones, and all that came up at the table. */
  market: Quote[];
  /** What most people wanted, once that is known. */
  verdict?: Verdict;
  /** Dollars from other chains, by whose they are and where they left. */
  trips: Trip[];
  bought: Bought | null;
  /** Why nothing was bought, or why the meeting broke off. */
  ending: string;
};

/** A meeting that nobody has spoken at. */
export const blank = (id: string, seats: Seat[], minimum: number): Progress => ({
  ...{ id, seats, minimum },
  title: "Tonight",
  lines: [],
  speaking: new Set(),
  isDeciding: false,
  decisions: [],
  market: [],
  trips: [],
  bought: null,
  ending: "",
});

/** Adds one step to the meetings of tonight. */
export function follow(meetings: Progress[], step: Step): Progress[] {
  if (step.type === "seated") {
    return [...meetings, { ...blank(step.meeting, step.seats, step.minimum), market: step.market }];
  }
  const change = (next: Partial<Progress>) =>
    meetings.length > 0
      ? [...meetings.slice(0, -1), { ...meetings.at(-1)!, ...next }]
      : [{ ...blank("none", [], 0), ...next }];
  const now = meetings.at(-1);
  const without = (who: string) => new Set([...(now?.speaking ?? [])].filter((w) => w !== who));
  switch (step.type) {
    case "absent": {
      const WHY = {
        limits: "’s limits leave nothing to spend tonight, so their agent stays home.",
        rules: " hasn’t set the rules for their agent yet, so it stays home.",
        alone: " has nobody to meet tonight. Everyone else is further away than they, or the others, allow.",
      };
      const ending = step.people.map(({ name, why }) => name + WHY[why]).join(" ");
      return [{ ...blank("absent", [], 0), ending }];
    }
    case "speaking":
      return change({ speaking: new Set([...(now?.speaking ?? []), step.who]) });
    case "silent":
      return change({ speaking: without(step.who) });
    case "said": {
      const speaking = without(step.line.who);
      const { line, price } = step;
      const others = (now?.market ?? []).filter(({ id }) => id !== line.backs?.id);
      const market = line.backs && price ? [{ ...line.backs, price }, ...others] : now?.market;
      return change({ speaking, lines: [...(now?.lines ?? []), line], ...(market && { market }) });
    }
    case "deciding":
      return change({ isDeciding: true });
    case "decided":
      return change({ isDeciding: false, decisions: step.decisions });
    case "moved": {
      const { trip } = step;
      const others = (now?.trips ?? []).filter(({ who, from }) => who !== trip.who || from !== trip.from);
      return change({ trips: [...others, trip] });
    }
    case "bought":
      return change({ bought: step.bought });
    case "nothing":
      return change({ ending: step.reason });
    case "stopped":
      return change({ ending: step.reason, speaking: new Set(), isDeciding: false });
    case "buying":
      return change({ verdict: step.verdict });
    case "paused":
    case "told":
      return meetings;
  }
}

export function fromMinutes({ id, minutes, bought, trips = [] }: MeetingView): Progress {
  const { at, seats, lines, decisions, outcome } = JSON.parse(minutes) as Minutes;
  const when = new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  const what = bought ? `${bought.share.name}, ${showUsd(bought.total)}` : "nothing bought";
  return {
    ...blank(id, seats, 0),
    ...{ lines, decisions, trips, bought },
    title: `${when}: ${what}`,
    ending: bought ? "" : "nothing" in outcome ? outcome.nothing : "The contract refused the purchase.",
  };
}

type Props = { progress: Progress; record?: MeetingView; me?: string };

export function Meeting({ progress, record, me }: Props) {
  const { seats, lines, speaking, isDeciding, decisions, trips, bought, ending, minimum } = progress;
  if (seats.length === 0) return <p className="ending">{ending}</p>;
  const lead = leading(seats, lines);
  const total = bought?.total ?? (ending ? 0 : (lead?.dollars ?? 0));
  const about = bought?.share.name ?? (ending ? "Nothing bought" : lead?.share.name);
  const isIn = bought ? new Set(bought.parts.map((p) => p.who)) : undefined;

  return (
    <div className="meeting">
      <Table
        seats={seats}
        speaking={speaking}
        isIn={isIn}
        middle={[showUsd(total), ...(about ? [about] : [])]}
        fill={bought ? 1 : minimum > 0 ? total / minimum : 0}
      />
      <div>
        <Talk lines={lines} seats={seats} me={me} />
        {speaking.size > 0 && (
          <p className="working" role="status">
            {speaking.size > 1
              ? "Every agent is doing its homework…"
              : `${seats.find((s) => speaking.has(s.who))?.name}’s agent is thinking…`}
          </p>
        )}
        {isDeciding && <p className="working" role="status">Each agent decides for its own person…</p>}
        {decisions.length > 0 && (
          <ul className="decisions">
            {decisions.map(({ who, name, amounts, why }) => {
              const part = bought?.parts.find((p) => p.who === who);
              const offered = Math.max(0, ...Object.values(amounts));
              const sum = part?.amount ?? (bought ? 0 : offered);
              return (
                <li key={who}>
                  <strong>{sum > 0 ? `${name}: ${showUsd(sum)}` : `${name} stays out`}</strong> {why}
                </li>
              );
            })}
          </ul>
        )}
        <Trips trips={trips} />
        {bought && (
          <div className="bought">
            <h3>
              Bought {bought.share.name} for {showUsd(bought.total)}
            </h3>
            <ul>
              {bought.parts.map(({ who, name, amount, shares }) => (
                <li key={who}>
                  <span>{name}</span>
                  <span>
                    {showUsd(amount)} for {showShares(shares)} shares
                  </span>
                </li>
              ))}
            </ul>
            {bought.closedSince && (
              <p>
                The stock market was closed, so this is the last price paid there, from{" "}
                {new Date(bought.closedSince).toLocaleDateString([], { dateStyle: "long", timeZone: "UTC" })}.
              </p>
            )}
            <a href={bought.url}>See it on Stellar</a>
          </div>
        )}
        {ending && <p className="ending">{ending}</p>}
        {record?.bought && <Proof record={record} />}
      </div>
    </div>
  );
}

/** Everything the agents said to each other, in the order they said it. */
export const Talk = ({ lines, seats, me }: { lines: Line[]; seats: Seat[]; me?: string }) => (
  <ol className="talk" aria-live="polite">
    {lines.map((line, i) => (
      <Said key={i} line={line} seat={seats.find(({ who }) => who === line.who)} isMine={line.who === me} />
    ))}
  </ol>
);

function Said({ line, seat, isMine }: { line: Line; seat?: Seat; isMine: boolean }) {
  const { name, text, backs, upTo, sources } = line;
  const from = seat && [seat.work, seat.place.city, seat.place.country].filter(Boolean).join(", ");
  return (
    <li>
      <h4>
        {isMine ? "Your agent" : `${name}’s agent`}
        {!isMine && from && <small>{from}</small>}
      </h4>
      <p>{text}</p>
      <p className="stand">
        {backs ? `Backs ${backs.name}, up to ${showUsd(upTo)}` : "Backs nothing yet"}
        {sources.map(({ url, title }) => (
          <a key={url} href={url} rel="nofollow noopener" target="_blank">
            {title}
          </a>
        ))}
      </p>
    </li>
  );
}

/** Works out the fingerprint of the minutes in the visitor's own browser. */
function Proof({ record: { minutes } }: { record: MeetingView }) {
  const [print, setPrint] = useState("");
  useEffect(() => {
    crypto.subtle?.digest("SHA-256", new TextEncoder().encode(minutes)).then((hash) =>
      setPrint([...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("")),
    );
  }, [minutes]);
  return (
    <p className="proof">
      Nobody can rewrite this talk. Its fingerprint, worked out just now on your device, is{" "}
      <code>{print}</code>. The purchase carries the same one in the event “agreed” of{" "}
      <a href={explorerContract(deployment.seabe)}>the contract</a>.
    </p>
  );
}
