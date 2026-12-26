"use client";

import { useEffect, useRef, useState } from "react";
import type { Step } from "@/lib/agent";
import type { Family } from "@/lib/family";
import { money, shares, when } from "@/lib/format";
import { PEOPLE, type Person } from "@/lib/people";
import { MARKETS } from "@/lib/shelf";
import { type Held, hold, later, loadHeld, saveHeld } from "@/lib/waiting";
import { MemberLimit } from "./MemberLimit";
import { Purchase } from "./Purchase";
import { type Answer, Steps } from "./Steps";

type Props = { family: Family; onChange: (family: Family) => void; onRestart: () => void };

/** A transfer in progress, kept so that a reload doesn't lose sight of it. */
const TRANSFER = "seabe-transfer";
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
  const [person, setPerson] = useState<Person>("mom");
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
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

  /** `order` is the waiting purchase being tried again, if this is one. */
  async function follow(url: string, body: unknown, before: Step[], order?: string) {
    setBusy(true);
    setError("");
    setSteps(before);
    trail.current?.scrollIntoView({ block: "nearest" });
    try {
      let transfer = "";
      for await (const step of readSteps(url, body)) {
        setSteps((all) => [...all, step]);
        if ("transfer" in step) transfer = step.transfer;
        if (step.type === "waiting") keep(hold(loadHeld(family.planId), step));
        else if (order) keep(loadHeld(family.planId).filter((h) => h.order !== order));
      }
      if (transfer) await waitFor(transfer);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  /** Follows dollars until they land, and on to the next transfer if there is one. */
  async function waitFor(first: string) {
    let transfer = first;
    localStorage.setItem(TRANSFER, transfer);
    let started = Date.now();
    while (transfer) {
      if (Date.now() - started > GIVE_UP_MS) {
        throw new Error("The dollars are taking a long time. Reload the page later to check again.");
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
      let next: string | undefined;
      for await (const step of readSteps("/api/arrive", { transfer })) {
        next = "transfer" in step ? step.transfer : (next ?? "");
        setSteps((all) => [...all, step]);
      }
      if (next === undefined) continue; // still on its way
      transfer = next;
      started = Date.now();
      localStorage.setItem(TRANSFER, transfer);
      await refresh();
    }
    localStorage.removeItem(TRANSFER);
  }

  useEffect(() => {
    const transfer = localStorage.getItem(TRANSFER);
    if (!transfer) return;
    setBusy(true);
    waitFor(transfer)
      .then(refresh)
      .catch((e: Error) => {
        localStorage.removeItem(TRANSFER);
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

  const answer = (pending: string, answer: Answer) =>
    void follow("/api/answer", { pending, answer }, steps.filter((s) => s.type !== "ask"));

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
            ? `Your family owns ${money(total)} of the places it shops`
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
                    <strong>{h.share.name}</strong>, {money(h.dollars)} for {PEOPLE[h.person]}.{" "}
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
          It matches {family.matchPercent}% of what anyone spends, up to {money(family.monthlyCap)} a
          month, for purchases up to {money(family.maxPurchase)}.
        </p>
        {family.markets
          .filter(({ cap }) => cap > 0)
          .map(({ market, cap, spent }) => (
            <div key={market} className="part">
              <p>
                <strong>{MARKETS[market].name}</strong> {money(spent)} of {money(cap)}
              </p>
              <div className="meter" aria-hidden="true">
                <i style={{ width: `${Math.min(100, (spent / cap) * 100)}%` }} />
              </div>
            </div>
          ))}
        <p>
          {money(family.balance)} is in the pot on Stellar.
          {family.crossChain && " The rest stays in your own wallet on Arc until a purchase needs it."}
        </p>
        {family.paused && <p className="error">Paused. The contract won’t spend anything.</p>}
        <div className="row">
          <button className="plain" disabled={busy} onClick={() => control(family.paused ? "resume" : "pause")}>
            {family.paused ? "Resume" : "Pause"}
          </button>
          {family.crossChain && (
            <button className="plain" disabled={busy} onClick={() => void follow("/api/fund", {}, [])}>
              Send $0.50 ahead
            </button>
          )}
          <button className="plain" disabled={busy || family.balance === 0} onClick={() => control("withdraw")}>
            Take my money back
          </button>
          <button className="plain" disabled={busy} onClick={onRestart}>
            New rule
          </button>
        </div>
        {receipt && (
          <p>
            Done. <a href={receipt} target="_blank" rel="noreferrer">See it on Stellar</a>
          </p>
        )}
      </aside>

      <Purchase
        busy={busy}
        person={person}
        onPerson={setPerson}
        onSend={(body) => void follow("/api/message", body, [])}
      />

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
