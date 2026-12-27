"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { act, call, phoneLink } from "@/lib/device";
import { explorerAccount } from "@/lib/explorer";
import { showUsd } from "@/lib/money";
import type { PrivateView, WorkerView } from "@/lib/types";
import { GoalsField, LimitFields, ReachField } from "./PersonFields";
import { QrCode } from "./QrCode";
import { useTask } from "./useTask";

type Props = {
  /** The page this worker's phone opens. */
  page: string;
  worker: WorkerView;
  onChange: () => Promise<void>;
};

/** What only the worker sees: their agent's messages, their wishes and their limits. */
export function WorkerPhone({ page, worker, onChange }: Props) {
  const { address, holdings, reach } = worker;
  const [view, setView] = useState<PrivateView>();
  const [link, setLink] = useState("");
  const { busy, error, run } = useTask();

  const load = useCallback(
    async () => setView(await call<PrivateView>(`workers/${address}`, "GET", undefined, address)),
    [address],
  );
  // A new share means a meeting has ended, and the agent has written about it.
  const owned = holdings.map(({ shares }) => shares).join();
  useEffect(() => {
    run("Opening…", load);
  }, [run, load, owned]);

  function changeWishes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { goals, reach } = Object.fromEntries(new FormData(event.currentTarget));
    run("Telling the agent…", () => call(`workers/${address}`, "PATCH", { goals, reach }, address));
  }

  function changeLimits(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [dailyMax, keep] = [Number(form.get("dailyMax")), Number(form.get("keep"))];
    run("Changing the limits on Stellar…", async () => {
      await act({ kind: "limits", address, dailyMax, keep });
      await load();
    });
  }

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
          <form onSubmit={changeWishes}>
            <GoalsField value={view.goals} />
            {view.mandate && (
              <p>
                Your words stay with your agent. This is all it took to the last table:{" "}
                <q>{view.mandate}</q>
              </p>
            )}
            <ReachField value={reach} />
            <button className="plain" disabled={busy !== null}>
              Tell the agent
            </button>
          </form>
          <form onSubmit={changeLimits}>
            <LimitFields dailyMax={view.dailyMax} keep={view.keep} />
            <button className="plain" disabled={busy !== null}>
              Sign the new limits
            </button>
          </form>
          {link ? (
            <div>
              <h4>Scan this with the worker’s phone</h4>
              <QrCode text={link} label="Code that hands this account to another phone" />
              <p>Whoever scans it holds the account, so show it to nobody else.</p>
            </div>
          ) : (
            <button className="plain" onClick={() => setLink(phoneLink(page, address))}>
              Use on another phone
            </button>
          )}
        </>
      )}
    </div>
  );
}
