"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { acceptPhoneLink, act, call, heldHere, newKeys, proofFor, rememberAccount } from "@/lib/device";
import { showLocal, showShares, showUsd } from "@/lib/money";
import { readSteps } from "@/lib/steps";
import type { AccountView, Person } from "@/lib/types";
import { follow, fromMinutes, Meeting, type Progress } from "./Meeting";
import { TipCode } from "./TipCode";
import { useTask } from "./useTask";
import { usePayments } from "./usePayments";
import { WorkerPhone } from "./WorkerPhone";

/** How many sample workers sit down with someone who would be alone. */
const SAMPLES = 3;

/** One person's own page: their code, their tips, and what their agent does with them. */
export function Account({ address }: { address: string }) {
  const [view, setView] = useState<AccountView>();
  const [isHere, setHere] = useState(true);
  const [tonight, setTonight] = useState<Progress[]>([]);
  const [failed, setFailed] = useState("");
  const { busy, error, run } = useTask();

  const refresh = useCallback(async () => {
    try {
      const next = await call<AccountView>(`accounts/${address}`, "GET", undefined, address);
      setView(next);
      rememberAccount({ address, name: next.me.name });
      setFailed("");
    } catch (e) {
      setFailed((e as Error).message);
    }
  }, [address]);

  useEffect(() => {
    acceptPhoneLink();
    if (heldHere().includes(address)) refresh();
    else setHere(false);
  }, [address, refresh]);
  usePayments(view && [address], view?.ledger, refresh);

  /** Makes sure that sample workers were tipped too, so that their agents have something to add. */
  async function bringSamples({ me, samples }: AccountView) {
    let company = samples.slice(0, SAMPLES);
    if (company.length < 2) {
      const { city, country } = me.place;
      const description = `${SAMPLES} people with different tipped jobs in ${[city, country].filter(Boolean).join(", ")}`;
      const { people } = await call<{ people: Person[] }>("invent", "POST", { description });
      const addresses = newKeys(people.length);
      const joining = people.map((person, i) => ({ ...person, address: addresses[i] }));
      await act({ kind: "join", samplesFor: address, people: joining });
      company = addresses.map((sample) => ({ address: sample, tips: 0 }));
    }
    const tips = company
      .filter((sample) => sample.tips < 1)
      .map((sample) => {
        const dollars = Math.round(200 + Math.random() * 200) / 100;
        return call("tips", "POST", { workers: [sample.address], dollars });
      });
    await Promise.all(tips);
  }

  const endDay = () =>
    run("Your agent is on its way to the table…", async () => {
      setTonight([]);
      // Someone may have been tipped since this page was loaded.
      const now = await call<AccountView>(`accounts/${address}`, "GET", undefined, address);
      if (now.company.length === 0) await bringSamples(now);
      const reply = await fetch(`/api/accounts/${address}/day`, { method: "POST", headers: proofFor(address) });
      let progress: Progress[] = [];
      for await (const step of readSteps(reply)) {
        progress = follow(progress, step);
        setTonight(progress);
      }
      await refresh();
    });

  if (!isHere) {
    return (
      <section className="tip">
        <h1>This account is on another phone</h1>
        <p className="lead">Open it there, or tip its owner here.</p>
        <Link className="button" href={`/t/${address}`}>
          Leave a tip
        </Link>
      </section>
    );
  }
  if (!view) {
    return failed ? (
      <p className="page error" role="alert">{failed}</p>
    ) : (
      <p className="page working" role="status">Opening your account…</p>
    );
  }

  const { me, meetings, rates } = view;
  const local = showLocal(me.tips, me.currency, rates);
  const live = new Set(tonight.map((p) => p.id));
  const past = meetings.filter((m) => !live.has(m.id));

  return (
    <>
      <section className="day account">
        <TipCode address={address} name={me.name} />
        <div className="total">
          <h1>{me.name}’s tips</h1>
          <p className="sum" aria-live="polite">{showUsd(me.tips)}</p>
          <p className="lead">
            {me.tips > 0
              ? `${local ? `${local}, from` : "From"} ${me.tipCount} ${me.tipCount === 1 ? "client" : "clients"}`
              : "Clients scan your code. Tips show up here."}
          </p>
          {me.holdings.length > 0 && (
            <div>
              <h2>You own</h2>
              <ul className="owns">
                {me.holdings.map(({ share, shares, worth }) => (
                  <li key={share.id}>
                    {showShares(shares)} {share.name}
                    {worth !== null && `, ${showUsd(worth)}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {failed && <p className="error" role="alert">{failed}</p>}
        </div>
      </section>

      <section className="day own-agent">
        <details>
          <summary>Your agent</summary>
          <WorkerPhone page={`/w/${address}`} worker={me} onChange={refresh} />
        </details>
      </section>

      <section className="night">
        <div className="head">
          <div>
            <h2>When the day ends</h2>
            <p>{outlook(view)}</p>
          </div>
          <button onClick={endDay} disabled={busy !== null || me.tips === 0}>
            End my day
          </button>
        </div>
        {busy && tonight.length === 0 && <p className="working" role="status">{busy}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {tonight.map((progress) => (
          <Meeting
            key={progress.id}
            progress={progress}
            record={meetings.find((m) => m.id === progress.id)}
          />
        ))}
        {past.map((meeting, i) => (
          <details key={meeting.id} open={i === 0 && me.tips === 0 && tonight.length === 0}>
            <summary>{fromMinutes(meeting).title}</summary>
            <Meeting progress={fromMinutes(meeting)} record={meeting} />
          </details>
        ))}
      </section>
    </>
  );
}

function outlook({ me, company }: AccountView): string {
  if (me.tips === 0) return "Your agent needs a tip to start with.";
  if (company.length === 0) {
    return "Nobody else has tips to pool yet, so sample workers join your agent’s table.";
  }
  const names = company.map(({ name, work, place }) => `${name} (${work}, ${place.city})`);
  return `Your agent will meet the agents of ${new Intl.ListFormat("en").format(names)}.`;
}
