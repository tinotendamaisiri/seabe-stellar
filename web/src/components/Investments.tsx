"use client";

import { act } from "@/lib/device";
import { showShares, showUsd } from "@/lib/money";
import type { MeetingView, Minutes, WorkerView } from "@/lib/types";
import { useTask } from "./useTask";

type Props = { me: WorkerView; meetings: MeetingView[]; onChange: () => Promise<void> };

/** Every purchase of this share that someone took part in, as Stellar recorded it. */
const proofsOf = (meetings: MeetingView[], address: string, ticker: string) =>
  meetings.flatMap(({ minutes, bought }) =>
    bought?.share.id === ticker && bought.parts.some(({ who }) => who === address)
      ? [{ url: bought.url, at: (JSON.parse(minutes) as Minutes).at }]
      : [],
  );

/** The shares someone owns through their tips, each with its proof. */
export function Investments({ me, meetings, onChange }: Props) {
  const { address, holdings } = me;
  const { busy, error, run } = useTask();

  const sell = (ticker: string, shares: number, name: string) =>
    run(`Selling ${name}…`, async () => {
      await act({ kind: "sell", address, ticker, shares });
      await onChange();
    });

  return (
    <section className="owned">
      <h3>Your investments</h3>
      {holdings.length === 0 && <p>Nothing yet. What your agent buys for you shows up here.</p>}
      <ul>
        {holdings.map(({ share, shares, paid, worth }) => {
          const proofs = proofsOf(meetings, address, share.id);
          return (
            <li key={share.id}>
              <h4>{share.name}</h4>
              <p>{showUsd(worth ?? paid)}</p>
              <small title={`${showShares(shares)} shares`}>From {showUsd(paid)} in tips</small>
              <button
                className="plain"
                disabled={busy !== null || worth === null}
                onClick={() => sell(share.id, shares, share.name)}
              >
                Sell
              </button>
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
