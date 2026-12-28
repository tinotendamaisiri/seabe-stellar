"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { act, call, heldHere, logOut, newKeys, openAbroad, proofFor, rememberAccount } from "@/lib/device";
import { limitsOf, sumUp } from "@/lib/rules";
import { nextShift } from "@/lib/clock";
import { LIVELY } from "@/lib/tables";
import type { AccountView, Person } from "@/lib/types";
import { Around } from "./Around";
import { Balance } from "./Balance";
import { Countdown } from "./Countdown";
import { Investments, talkId } from "./Investments";
import { blank, fromMinutes, Meeting } from "./Meeting";
import { MoneySide } from "./MoneySide";
import { Popular } from "./Popular";
import { RulesForm } from "./RulesForm";
import { Scene } from "./Scene";
import { SendMoney } from "./SendMoney";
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

  const look = useCallback(
    (leaving = "") => call<AccountView>(`accounts/${address}${leaving}`, "GET", undefined, address),
    [address],
  );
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
  // Accounts from before Seabe reached other chains get theirs here, and so does one where that failed.
  const { rules: known, ethereum } = view ?? {};
  useEffect(() => {
    if (known && !ethereum) openAbroad(address, limitsOf(known)).catch(console.error);
  }, [address, known, ethereum]);
  usePayments(view && [address], view?.ledger, refresh);

  const clockOut = useCallback(
    (job: string) => {
      setOut(true);
      scrollTo({ top: 0 });
      return run("Clocking out…", async () => {
        clear();
        // Someone may have been tipped, or joined, since this page was loaded.
        const now = await look("?leaving");
        setView(now);
        if (now.me.tips > 0 && now.company.length < LIVELY) await bringSamples(now, job);
        const send = (method: string, body: object) =>
          fetch(`/api/accounts/${address}/day`, {
            method,
            headers: { "content-type": "application/json", ...proofFor(address) },
            body: JSON.stringify(body),
          });
        await play(await send("POST", { job }), (ticket) => send("PUT", { ticket }));
        await refresh();
      });
    },
    [address, run, clear, look, play, refresh],
  );

  function signOut() {
    logOut();
    router.push("/");
  }

  // The clock runs on while there is nothing to invest, or while a meeting is on.
  const isReady = (view?.me.tips ?? 0) > 0 && view?.rules !== undefined;
  const onEnd = useCallback((job: string) => void (isReady && !isOut && clockOut(job)), [isReady, isOut, clockOut]);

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
        onLeave={() => setOut(false)}
        isBusy={busy !== null}
        error={error}
      />
    );
  }

  const { me, rules, meetings, letters, shifts, zone, around } = view;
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
        {!rules && (
          <section className="panel rules">
            <h2>Set your rules</h2>
            <p>Your agent can only invest inside them, so it waits for you.</p>
            <RulesForm address={address} onChange={refresh} />
          </section>
        )}
        <section className="panel clock">
          {shifts.length > 0 && <Countdown shifts={shifts} zone={zone} onEnd={onEnd} />}
          <button
            onClick={() => clockOut(shifts.length > 0 ? nextShift(shifts, zone).shift.work : me.work)}
            disabled={!isReady}
          >
            Clock out now
          </button>
          {me.tips > 0 ? <Around around={around} /> : <p className="around">Your agent starts with your next tip.</p>}
          {rules && (
            <p className="policy">
              <strong>Your rules:</strong> {sumUp(rules)}{" "}
              <button type="button" className="link" onClick={() => setChanging(true)}>
                Change
              </button>
            </p>
          )}
          {failed && <p className="error" role="alert">{failed}</p>}
        </section>
        <MoneySide>
          <Balance view={view} />
          <SendMoney address={address} balance={view.balance} onChange={refresh} />
          <Investments me={me} meetings={meetings} onChange={refresh} />
          {meetings.length > 0 && (
            <section className="evenings">
              <h2>What the agents said</h2>
              {meetings.map((meeting) => (
                <details key={meeting.id} id={talkId(meeting.id)}>
                  <summary>{fromMinutes(meeting).title}</summary>
                  {letters.filter((letter) => letter.meeting === meeting.id).map(({ at, text }) => <p key={at}>{text}</p>)}
                  <div className="night talked">
                    <Meeting progress={fromMinutes(meeting)} record={meeting} me={address} />
                  </div>
                </details>
              ))}
            </section>
          )}
        </MoneySide>
        <Popular address={address} />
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
