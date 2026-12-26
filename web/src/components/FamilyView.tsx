"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Step } from "@/lib/agent";
import { COMPANIES, type Ticker } from "@/lib/companies";
import type { Family } from "@/lib/family";
import { money, shares } from "@/lib/format";
import { SAMPLES } from "@/lib/samples";
import { MomsLimit } from "./MomsLimit";
import { Steps } from "./Steps";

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
  const [text, setText] = useState("");
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const trail = useRef<HTMLElement>(null);

  async function refresh() {
    const response = await fetch("/api/plan");
    const { family: fresh } = await response.json();
    if (fresh) onChange(fresh);
  }

  async function follow(url: string, body: unknown, before: Step[]) {
    setBusy(true);
    setError("");
    setSteps(before);
    trail.current?.scrollIntoView({ block: "nearest" });
    try {
      let transfer = "";
      for await (const step of readSteps(url, body)) {
        setSteps((all) => [...all, step]);
        if (step.type === "sent") transfer = step.transfer;
      }
      if (transfer) await waitFor(transfer);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  /** Checks on a transfer until it arrives, then follows what happens next. */
  async function waitFor(transfer: string) {
    localStorage.setItem(TRANSFER, transfer);
    const started = Date.now();
    for (let arrived = false; !arrived; ) {
      if (Date.now() - started > GIVE_UP_MS) {
        throw new Error("The dollars are taking a long time. Reload the page later to check again.");
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
      for await (const step of readSteps("/api/arrive", { transfer })) {
        arrived = true;
        setSteps((all) => [...all, step]);
      }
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

  const send = (event: FormEvent) => {
    event.preventDefault();
    void follow("/api/message", { text }, []);
  };
  const answer = (pending: string, ticker: Ticker | null) =>
    void follow("/api/answer", { pending, ticker }, steps.filter((s) => s.type !== "ask"));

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

  const total = family.holdings.reduce((sum, h) => sum + h.worth, 0);
  const used = family.cap > 0 ? Math.min(100, (family.spent / family.cap) * 100) : 100;

  return (
    <div className="family">
      <section className="mom">
        <h1>
          {total > 0 ? `Mom owns ${money(total)} of the places she shops` : "Mom doesn’t own a share yet"}
        </h1>
        {family.holdings.length === 0 ? (
          <p className="quiet">Pick a message below to buy her first one.</p>
        ) : (
          <ul className="holdings">
            {family.holdings.map((h) => (
              <li key={h.ticker}>
                <strong>{COMPANIES[h.ticker].name}</strong>
                <span>{COMPANIES[h.ticker].does}</span>
                <b>{shares(h.shares)} of a share</b>
                <span>worth {money(h.worth)}</span>
              </li>
            ))}
          </ul>
        )}
        <MomsLimit family={family} busy={busy} onChange={onChange} />
      </section>

      <aside className="yours">
        <h2>Your rule</h2>
        <p>
          Match {family.matchPercent}% of what Mom spends, up to {money(family.monthlyCap)} a month,
          for purchases up to {money(family.maxPurchase)}.
        </p>
        <div className="meter" role="img" aria-label={`${money(family.spent)} of ${money(family.cap)} used this month`}>
          <i style={{ width: `${used}%` }} />
        </div>
        <p>
          {money(family.spent)} of {money(family.cap)} used this month.{" "}
          {money(family.balance)} in the contract.
        </p>
        {family.crossChain && (
          <p>
            Your dollars stay in your wallet on Arc. When Mom buys something, the agent brings over
            only what that purchase needs.
          </p>
        )}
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

      <section className="paste">
        <h2>Mom just paid for something</h2>
        <p>Pick a sample message, or write your own. The samples are made up.</p>
        <div className="row">
          {SAMPLES.map((s) => (
            <button key={s.label} type="button" className="plain" disabled={busy} onClick={() => setText(s.text())}>
              {s.label}
            </button>
          ))}
        </div>
        <form onSubmit={send}>
          <label htmlFor="message">Payment message</label>
          <textarea
            id="message"
            rows={5}
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="EcoCash: You have paid…"
            required
          />
          <button disabled={busy || !text.trim()}>{busy ? "Working…" : "Give it to the agent"}</button>
        </form>
      </section>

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
