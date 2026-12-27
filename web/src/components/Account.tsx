"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { acceptPhoneLink, act, call, heldHere, newKeys, proofFor, rememberAccount } from "@/lib/device";
import { nextShift } from "@/lib/clock";
import { showUsd } from "@/lib/money";
import { LIVELY } from "@/lib/tables";
import type { AccountView, Person, Verdict } from "@/lib/types";
import { Around } from "./Around";
import { Balance } from "./Balance";
import { Countdown } from "./Countdown";
import { Jobs } from "./Jobs";
import { blank, fromMinutes, Meeting } from "./Meeting";
import { Scene } from "./Scene";
import { TipCode } from "./TipCode";
import { useTask } from "./useTask";
import { useEvening } from "./useEvening";
import { usePayments } from "./usePayments";
import { WorkerPhone } from "./WorkerPhone";

/** Someone's own page: their balance, their code, and the time until their agent goes to work. */
export function Account({ address }: { address: string }) {
  const [view, setView] = useState<AccountView>();
  const [isHere, setHere] = useState(true);
  const [isOut, setOut] = useState(false);
  const [failed, setFailed] = useState("");
  const { busy, error, run } = useTask();
  const { progress, play, clear } = useEvening();

  const look = useCallback(() => call<AccountView>(`accounts/${address}`, "GET", undefined, address), [address]);
  const refresh = useCallback(async () => {
    try {
      const next = await look();
      setView(next);
      rememberAccount({ address, name: next.me.name });
      setFailed("");
    } catch (e) {
      setFailed((e as Error).message);
    }
  }, [address, look]);

  useEffect(() => {
    acceptPhoneLink();
    if (heldHere().includes(address)) refresh();
    else setHere(false);
  }, [address, refresh]);
  usePayments(view && [address], view?.ledger, refresh);

  const day = useCallback(
    (method: string, body: unknown) =>
      fetch(`/api/accounts/${address}/day`, {
        method,
        headers: { "content-type": "application/json", ...proofFor(address) },
        body: JSON.stringify(body),
      }),
    [address],
  );

  const clockOut = useCallback(
    (job: string) => {
      setOut(true);
      scrollTo({ top: 0 });
      return run("Clocking out…", async () => {
        clear();
        // Someone may have been tipped, or joined, since this page was loaded.
        const now = await look();
        setView(now);
        if (now.me.tips > 0 && now.company.length < LIVELY) await bringSamples(now, job);
        await play(await day("POST", { job }));
        await refresh();
      });
    },
    [run, clear, look, play, day, refresh],
  );

  const answer = ({ held }: Verdict, isIn: boolean) =>
    run("Settling…", async () => {
      await play(await day("PUT", { held, isIn }));
      await refresh();
    });

  // The clock runs on while there is nothing to invest, or while a meeting is on.
  const hasTips = (view?.me.tips ?? 0) > 0;
  const onEnd = useCallback((job: string) => void (hasTips && !isOut && clockOut(job)), [hasTips, isOut, clockOut]);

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
  if (isOut) {
    return (
      <Scene
        me={address}
        progress={progress ?? EMPTY}
        onAnswer={answer}
        onLeave={() => setOut(false)}
        isBusy={busy !== null}
        error={error}
      />
    );
  }

  const { me, meetings, shifts, zone, around } = view;
  return (
    <>
      <section className="account">
        <div className="wallet-side">
          <h1>{me.name}</h1>
          <Balance view={view} />
          <TipCode address={address} name={me.name} />
        </div>
        <div className="clock-side">
          {shifts.length > 0 && <Countdown shifts={shifts} zone={zone} onEnd={onEnd} />}
          <Around around={around} />
          <button
            onClick={() => clockOut(shifts.length > 0 ? nextShift(shifts, zone).shift.work : me.work)}
            disabled={!hasTips}
          >
            Clock out now
          </button>
          {!hasTips && <small>Your agent starts with your next tip.</small>}
          {failed && <p className="error" role="alert">{failed}</p>}
        </div>
      </section>

      <section className="past">
        <h2>Your investments</h2>
        {me.holdings.length === 0 && <p>Nothing yet.</p>}
        <ul>
          {me.holdings.map(({ share, paid, worth }) => (
            <li key={share.id}>
              <h3>{share.name}</h3>
              <p>
                {showUsd(worth ?? paid)} <small>from {showUsd(paid)} in tips</small>
              </p>
            </li>
          ))}
        </ul>
        {meetings.map((meeting) => (
          <details key={meeting.id}>
            <summary>{fromMinutes(meeting).title}</summary>
            <div className="night talked">
              <Meeting progress={fromMinutes(meeting)} record={meeting} />
            </div>
          </details>
        ))}
      </section>

      <section className="settings">
        <details>
          <summary>Your jobs</summary>
          <Jobs address={address} shifts={shifts} onChange={refresh} />
        </details>
        <details>
          <summary>Your agent</summary>
          <WorkerPhone page={`/w/${address}`} worker={me} onChange={refresh} />
        </details>
      </section>
    </>
  );
}

/** A scene before anybody has arrived. */
const EMPTY = blank("none", [], 0);

/** Fewer sample groups than this make no table. */
const FEWEST = 2;

/** Fills seats with sample groups while few real people can come, and has them tipped. */
async function bringSamples({ me, samples }: AccountView, job: string) {
  let company = samples;
  if (company.length < FEWEST) {
    const place = me.reach === "world" ? "" : `${me.place.city}, ${me.place.country}`;
    const { people } = await call<{ people: Person[] }>("invent", "POST", { company: job, place });
    const addresses = newKeys(people.length);
    const joining = people.map((person, i) => ({ ...person, address: addresses[i] }));
    await act({ kind: "join", samplesFor: me.address, people: joining });
    company = addresses.map((sample) => ({ address: sample, tips: 0 }));
  }
  const tips = company
    .filter((sample) => sample.tips < 1)
    .map((sample) => {
      const dollars = Math.round(300 + Math.random() * 900) / 100;
      return call("tips", "POST", { workers: [sample.address], dollars });
    });
  await Promise.all(tips);
}
