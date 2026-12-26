"use client";

import { useEffect, useRef, useState } from "react";
import type { Step } from "@/lib/agent";
import type { Family } from "@/lib/family";
import { money, shares, when } from "@/lib/format";
import { PEOPLE, type Person } from "@/lib/people";
import { phone } from "@/lib/phone";
import { amountOf, localToday, type Usage } from "@/lib/usage";
import { type Held, hold, later, loadHeld, saveHeld } from "@/lib/waiting";
import { DayPanel } from "./DayPanel";
import { MemberLimit } from "./MemberLimit";
import { PhonePanel } from "./PhonePanel";
import { Sources } from "./Sources";
import { type Answer, Steps } from "./Steps";

type Props = { family: Family; onChange: (family: Family) => void; onRestart: () => void };

/** Transfers in progress, kept so that a reload doesn't lose sight of them. */
const TRANSFERS = "seabe-transfers";
const POLL_MS = 4000;
const GIVE_UP_MS = 15 * 60_000;

/** Reads a streamed reply one step at a time. */
async function* readSteps(url: string, body: unknown): AsyncGenerator<Step> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok || !response.body) {
    const { error } = await response.json().catch(() => ({ error: "" }));
    throw new Error(error || "That didn’t work. Please try again.");
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    const lines = (rest + (value ?? "")).split("\n");
    rest = lines.pop()!;
    for (const line of lines) if (line) yield JSON.parse(line);
    if (done) return;
  }
}

export function FamilyView({ family, onChange, onRestart }: Props) {
  const [person, setPerson] = useState<Person>(family.me ?? "you");
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const [version, setVersion] = useState(0);
  const [held, setHeld] = useState<Held[]>([]);
  const trail = useRef<HTMLElement>(null);

  async function refresh() {
    const response = await fetch("/api/plan");
    const { family: fresh } = await response.json();
    if (fresh) onChange(fresh);
  }

  function keep(next: Held[]) {
    saveHeld(family.planId, next);
    setHeld(next);
  }

  /** `order` is the waiting order being tried again, if this is one. */
  async function follow(url: string, body: unknown, before: Step[], order?: string): Promise<Step[]> {
    let all = before;
    const add = (step: Step) => {
      all = [...all, step];
      setSteps(all);
    };
    setBusy(true);
    setError("");
    setSteps(before);
    trail.current?.scrollIntoView({ block: "nearest" });
    try {
      const transfers: string[] = [];
      for await (const step of readSteps(url, body)) {
        add(step);
        if ("transfer" in step) transfers.push(step.transfer);
        if (step.type === "waiting") keep(hold(loadHeld(family.planId), step));
        else if (order) keep(loadHeld(family.planId).filter((h) => h.order !== order));
      }
      await waitFor(transfers, add);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
    return all;
  }

  /** Follows dollars until they land, and each on to its next transfer if there is one. */
  async function waitFor(first: string[], add: (step: Step) => void) {
    let moving = first;
    let lastNews = Date.now();
    localStorage.setItem(TRANSFERS, JSON.stringify(moving));
    while (moving.length > 0) {
      if (Date.now() - lastNews > GIVE_UP_MS) {
        throw new Error("The dollars are taking a long time. Reload the page later to check again.");
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
      for (const transfer of moving) {
        const steps: Step[] = [];
        for await (const step of readSteps("/api/arrive", { transfer })) {
          steps.push(step);
          add(step);
        }
        if (steps.length === 0) continue; // still on its way
        const next = steps.flatMap((step) => ("transfer" in step ? step.transfer : []));
        moving = [...moving.filter((t) => t !== transfer), ...next];
        lastNews = Date.now();
        localStorage.setItem(TRANSFERS, JSON.stringify(moving));
        await refresh();
      }
    }
    localStorage.removeItem(TRANSFERS);
  }

  useEffect(() => {
    const transfers = JSON.parse(localStorage.getItem(TRANSFERS) ?? "[]");
    if (transfers.length === 0) return;
    setBusy(true);
    waitFor(transfers, (step) => setSteps((all) => [...all, step]))
      .then(refresh)
      .catch((e: Error) => {
        localStorage.removeItem(TRANSFERS);
        setError(e.message);
      })
      .finally(() => setBusy(false));
    // Only on the first load; later transfers are followed where they start.
  }, []);

  useEffect(() => setHeld(loadHeld(family.planId)), [family.planId]);

  // Buys what was waiting once its market opens, for as long as the app is open.
  useEffect(() => {
    if (busy) return;
    const check = () => {
      const due = held.find((h) => h.checkAt <= Date.now());
      if (!due) return;
      keep(later(held, due.order));
      void follow("/api/retry", { order: due.order }, [], due.order);
    };
    check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [held, busy]);

  /** One after another, because each may need dollars from the other blockchain. */
  async function use(usages: Usage[]) {
    let before: Step[] = [];
    for (const { app, kind, units, date } of usages) {
      const body = { person, today: localToday(), usage: { app, kind, units, date } };
      before = await follow("/api/usage", body, before);
    }
  }

  const close = (date: string) => void follow("/api/day", { person, today: localToday(), date }, []);

  const answer = (pending: string, answer: Answer) =>
    void follow(
      "/api/answer",
      { pending, answer },
      steps.filter((s) => s.type !== "ask" || s.pending !== pending),
    );

  async function control(action: "pause" | "resume" | "withdraw") {
    setBusy(true);
    setError("");
    const response = await fetch("/api/control", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const body = await response.json().catch(() => ({}));
    if (response.ok) {
      onChange(body.family);
      setReceipt(body.url);
    } else setError(body.error ?? "That didn’t work. Please try again.");
    setBusy(false);
  }

  const total = family.members.flatMap((m) => m.holdings).reduce((sum, h) => sum + h.worth, 0);
  const member = family.members.find((m) => m.person === person)!;

  return (
    <div className="family">
      <section className="mom">
        <h1>
          {total > 0
            ? `Your family owns ${money(total)} of what it scrolls`
            : "Your family doesn’t own a share yet"}
        </h1>
        <div className="people">
          {family.members.map((m) => (
            <div key={m.person}>
              <h2>{PEOPLE[m.person]}</h2>
              {m.holdings.length === 0 && <p className="quiet">No shares yet</p>}
              <ul className="holdings">
                {m.holdings.map((h) => (
                  <li key={h.id}>
                    <strong>{h.name}</strong>
                    <b>{money(h.worth)}</b>
                    <span>{shares(h.shares)} of a share</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {held.length > 0 && (
          <div className="held">
            <h2>Waiting for a market to open</h2>
            <ul>
              {held.map((h) => (
                <li key={h.order}>
                  <span>
                    <strong>{h.share.name}</strong>, {money(h.dollars)} for {h.person === "you" ? "your" : `${PEOPLE[h.person]}’s`} {h.app}.{" "}
                    {h.opensAt ? `Opens ${when(h.opensAt)}.` : "Waiting for its first price."}
                  </span>
                  <button
                    className="plain"
                    disabled={busy}
                    onClick={() => keep(held.filter((other) => other !== h))}
                  >
                    Cancel
                  </button>
                </li>
              ))}
            </ul>
            <p className="quiet">The agent buys these when you have the app open after that.</p>
          </div>
        )}
        {!family.arcAnswers && (
          <p className="error">We can’t reach Arc right now, so shares held there are missing here.</p>
        )}
        <MemberLimit key={member.person} {...{ family, member, busy, onChange }} />
      </section>

      <aside className="yours">
        <h2>The family pot</h2>
        <p>
          {family.rates.map(({ kind, dollars, per, dailyMax }) => (
            <span key={kind}>
              {money(dollars)} for {kind === "SCREEN" ? "an hour in an app" : `every ${per.toLocaleString("en-US")} AI tokens`}
              , up to {amountOf({ kind, units: dailyMax })} a day.{" "}
            </span>
          ))}
        </p>
        <div className="part">
          <p>
            <strong>This month</strong> {money(family.spent)} of {money(family.monthlyCap)}
          </p>
          <div className="meter" aria-hidden="true">
            <i style={{ width: `${Math.min(100, (family.spent / family.monthlyCap) * 100)}%` }} />
          </div>
        </div>
        <p>
          {money(family.balance)} is in the pot on Stellar. The rest stays in the sponsor’s own
          wallet on Arc until someone earns a share.
        </p>
        {family.paused && <p className="error">Paused. The contract won’t spend anything.</p>}
        {!family.me && (
        <div className="row">
          <button className="plain" disabled={busy} onClick={() => control(family.paused ? "resume" : "pause")}>
            {family.paused ? "Resume" : "Pause"}
          </button>
          <button className="plain" disabled={busy} onClick={() => void follow("/api/fund", {}, [])}>
            Send $0.50 ahead
          </button>
          <button className="plain" disabled={busy || family.balance === 0} onClick={() => control("withdraw")}>
            Take my money back
          </button>
          <button className="plain" disabled={busy} onClick={onRestart}>
            New pot
          </button>
        </div>
        )}
        {receipt && (
          <p>
            Done. <a href={receipt} target="_blank" rel="noreferrer">See it on Stellar</a>
          </p>
        )}
      </aside>

      {phone() && <PhonePanel planId={family.planId} person={person} onReported={() => setVersion((n) => n + 1)} />}
      <DayPanel {...{ planId: family.planId, person, busy, version }} onClose={close} />
      {!phone() && (
        <Sources
          person={person}
          canChoose={!family.me}
          busy={busy}
          onPerson={setPerson}
          onUse={(usages) => void use(usages)}
        />
      )}

      <section className="trail" ref={trail} aria-live="polite">
        <h2>What the agent did</h2>
        {steps.length === 0 && !busy && (
          <p className="quiet">Each step shows here as it happens, with the pages it read.</p>
        )}
        <Steps steps={steps} busy={busy} onAnswer={answer} />
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </div>
  );
}
