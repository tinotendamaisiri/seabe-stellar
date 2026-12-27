"use client";

import { act } from "@/lib/device";
import { showShares, showUsd } from "@/lib/money";
import type { WorkerView } from "@/lib/types";
import { useTask } from "./useTask";

/** The shares someone owns through their tips. */
export function Investments({ me, onChange }: { me: WorkerView; onChange: () => Promise<void> }) {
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
        {holdings.map(({ share, shares, paid, worth }) => (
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
          </li>
        ))}
      </ul>
      {busy && <p className="working" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
