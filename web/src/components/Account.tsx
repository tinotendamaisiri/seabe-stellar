"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { act, call, heldHere, logOut, newKeys, proofFor, rememberAccount } from "@/lib/device";
import { nextShift } from "@/lib/clock";
import { LIVELY } from "@/lib/tables";
import type { AccountView, Person, Verdict } from "@/lib/types";
import { Around } from "./Around";
import { Balance } from "./Balance";
import { Countdown } from "./Countdown";
import { Investments } from "./Investments";
import { blank, fromMinutes, Meeting } from "./Meeting";
import { MoneySide } from "./MoneySide";
import { Scene } from "./Scene";
import { Settings } from "./Settings";
import { TipCode } from "./TipCode";
import { useTask } from "./useTask";
import { useEvening } from "./useEvening";
import { usePayments } from "./usePayments";

/** Someone's own page: their balance, their code, and the time until their agent goes to work. */
export function Account({ address, site }: { address: string; site: string | null }) {
  const [view, setView] = useState<AccountView>();
  const [isHere, setHere] = useState(true);
  const [isOut, setOut] = useState(false);
  const [isChanging, setChanging] = useState(false);
  const [failed, setFailed] = useState("");
  const router = useRouter();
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

  function signOut() {
    logOut();
    router.push("/");
  }

  // The clock runs on while there is nothing to invest, or while a meeting is on.
  const hasTips = (view?.me.tips ?? 0) > 0;
  const onEnd = useCallback((job: string) => void (hasTips && !isOut && clockOut(job)), [hasTips, isOut, clockOut]);

  if (!isHere) {
    return (
      <section className="tip">
        <h1>This account isn’t open on this device</h1>
        <p className="lead">Log in if it’s yours, or tip its owner.</p>
        <div className="row">
          <Link className="button" href="/login">
            Log in
          </Link>
          <Link className="button plain" href={`/t/${address}`}>
            Leave a tip
          </Link>
        </div>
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

  const { me, meetings, letters, shifts, zone, around } = view;
  return (
    <div className="account">
      <header className="corner">
        <button className="plain" onClick={() => setChanging(true)}>
          Settings
        </button>
        <button className="plain" onClick={signOut}>
          Sign out
        </button>
      </header>

      {/* Clients look at this part, so what someone has stays out of it. */}
      <section className="panel front">
        <h1>{me.name}</h1>
        <TipCode address={address} site={site} name={me.name} />
      </section>

      <div className="beside">
        <section className="panel clock">
          {shifts.length > 0 && <Countdown shifts={shifts} zone={zone} onEnd={onEnd} />}
          <button
            onClick={() => clockOut(shifts.length > 0 ? nextShift(shifts, zone).shift.work : me.work)}
            disabled={!hasTips}
          >
            Clock out now
          </button>
          {hasTips ? <Around around={around} /> : <p className="around">Your agent starts with your next tip.</p>}
          {failed && <p className="error" role="alert">{failed}</p>}
        </section>
        <MoneySide>
          <Balance view={view} />
          <Investments me={me} onChange={refresh} />
          {meetings.length > 0 && (
            <section className="evenings">
              <h2>Past evenings</h2>
              {meetings.map((meeting) => (
                <details key={meeting.id}>
                  <summary>{fromMinutes(meeting).title}</summary>
                  {letters.filter((letter) => letter.meeting === meeting.id).map(({ at, text }) => <p key={at}>{text}</p>)}
                  <div className="night talked">
                    <Meeting progress={fromMinutes(meeting)} record={meeting} />
                  </div>
                </details>
              ))}
            </section>
          )}
        </MoneySide>
      </div>

      {isChanging && (
        <Settings view={view} onChange={refresh} onClose={() => setChanging(false)} onSignOut={signOut} />
      )}
    </div>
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
