"use client";

import { act } from "@/lib/device";
import { feesFor, inWords } from "@/lib/fees";
import { showShares, showUsd } from "@/lib/money";
import type { Holding, MeetingView, Minutes, WorkerView } from "@/lib/types";
import { useTask } from "./useTask";

type Props = { me: WorkerView; meetings: MeetingView[]; onChange: () => Promise<void> };

/** Every purchase of this share that someone took part in, as Stellar recorded it. */
const proofsOf = (meetings: MeetingView[], address: string, { share: { id }, isAbroad }: Holding) =>
  meetings.flatMap(({ minutes, bought }) =>
    bought?.share.id === id && bought.parts.some(({ who }) => who === address)
      ? [{ url: isAbroad ? bought.abroadUrl : bought.url, at: (JSON.parse(minutes) as Minutes).at }].filter(
          ({ url }) => url && (isAbroad || url !== bought.abroadUrl),
        )
      : [],
  );

/** The purchases of this share, each counted once if it was made with tips from here and from abroad. */
const eveningsOf = (meetings: MeetingView[], { share: { id }, isAbroad }: Holding) =>
  meetings.filter(({ bought }) => bought?.share.id === id && Boolean(bought.abroadUrl) === Boolean(isAbroad));

/** Where the page keeps the talk of an evening. */
export const talkId = (meeting: string) => `talk-${meeting}`;

function openTalk(meeting: string) {
  const talk = document.getElementById(talkId(meeting));
  if (talk instanceof HTMLDetailsElement) talk.open = true;
  talk?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** The shares someone owns through their tips, each with its proof. */
export function Investments({ me, meetings, onChange }: Props) {
  const { address, holdings } = me;
  const { busy, error, run } = useTask();

  const sell = ({ share: { id: ticker, name }, shares, isAbroad }: Holding) =>
    run(`Selling ${name}…`, async () => {
      await act({ kind: "sell", address, ticker, shares, ...(isAbroad && { isAbroad }) });
      await onChange();
    });

  return (
    <section className="owned">
      <h3>Your investments</h3>
      {holdings.length === 0 && <p>Nothing yet. What your agent buys for you shows up here.</p>}
      <ul>
        {holdings.map((holding) => {
          const { share, shares, paid, worth, isAbroad } = holding;
          const proofs = proofsOf(meetings, address, holding);
          const [latest] = eveningsOf(meetings, holding);
          return (
            <li key={share.id + (isAbroad ? "-abroad" : "")}>
              <h4>{share.name}</h4>
              <p>{showUsd(worth ?? paid)}</p>
              <small title={`${showShares(shares)} shares`}>From {showUsd(paid)} in tips{isAbroad && " abroad"}</small>
              <button
                className="plain"
                disabled={busy !== null || worth === null}
                onClick={() => sell(holding)}
              >
                Sell
              </button>
              <small className="fees">
                {inWords(feesFor(address, eveningsOf(meetings, holding)))}
              </small>
              {latest && (
                <button type="button" className="link" onClick={() => openTalk(latest.id)}>
                  What the agents said
                </button>
              )}
              {proofs.length > 0 && (
                <p className="proofs">
                  {proofs.map(({ url, at }) => (
                    <a key={url} href={url} target="_blank" rel="noopener">
                      {proofs.length === 1
                        ? "Proof on Stellar"
                        : `Proof, ${new Date(at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
                    </a>
                  ))}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {busy && <p className="working" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
