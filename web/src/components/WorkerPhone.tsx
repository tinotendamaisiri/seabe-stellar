"use client";

import { act } from "@/lib/device";
import { explorerAccount } from "@/lib/explorer";
import { showUsd } from "@/lib/money";
import type { WorkerView } from "@/lib/types";
import { LimitsForm, OtherPhone, WishesForm } from "./AgentForms";
import { usePrivate } from "./usePrivate";

type Props = {
  /** The page this worker's phone opens. */
  page: string;
  worker: WorkerView;
  onChange: () => Promise<void>;
};

/** What only the worker sees: their agent's messages, their wishes and their limits. */
export function WorkerPhone({ page, worker, onChange }: Props) {
  const { address, holdings, reach } = worker;
  // A new share means a meeting has ended, and the agent has written about it.
  const { view, load, busy, error, run } = usePrivate(address, holdings.map(({ shares }) => shares).join());

  const sell = (ticker: string, shares: number, name: string) =>
    run(`Selling ${name}…`, async () => {
      await act({ kind: "sell", address, ticker, shares });
      await Promise.all([load(), onChange()]);
    });

  return (
    <div className="phone">
      {busy && <p className="working" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {view && (
        <>
          <p>
            <a href={explorerAccount(address)}>{showUsd(view.balance)} in the account</a>. Nobody
            else can move it. The agent can only agree to a share, within the limits below.
          </p>
          <div>
            <h4>From the agent</h4>
            {view.messages.length === 0 && <p>Nothing yet. It writes after its first meeting.</p>}
            <ul className="messages">
              {view.messages.map(({ meeting, at, result, text }) => (
                <li key={meeting + at}>
                  <time dateTime={at}>{new Date(at).toLocaleString([], { dateStyle: "medium" })}</time>
                  {result && <p><strong>{result}</strong></p>}
                  {text !== result && <p>{text}</p>}
                </li>
              ))}
            </ul>
          </div>
          {holdings.map(({ share, shares, paid, worth }) => (
            <div className="holding" key={share.id}>
              <p>
                <strong>{share.name}</strong> paid {showUsd(paid)}
                {worth !== null && `, now worth ${showUsd(worth)}`}
              </p>
              <button
                className="plain"
                disabled={busy !== null || worth === null}
                onClick={() => sell(share.id, shares, share.name)}
              >
                Sell
              </button>
            </div>
          ))}
          <WishesForm {...{ address, view, reach, busy, run, load }} />
          <LimitsForm {...{ address, view, busy, run, load }} />
          <OtherPhone page={page} address={address} />
        </>
      )}
    </div>
  );
}
