"use client";

import { type FormEvent, useState } from "react";
import type { Family } from "@/lib/family";

export function RuleForm({ onCreated }: { onCreated: (family: Family) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const { submitter } = event.nativeEvent as SubmitEvent;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          matchPercent: Number(form.get("match")),
          monthlyCap: Number(form.get("cap")),
          maxPurchase: Number(form.get("max")),
          crossChain: submitter?.id === "cross-chain",
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      onCreated(body.family);
    } catch (e) {
      setError((e as Error).message || "That didn’t work. Please try again.");
      setBusy(false);
    }
  }

  return (
    <form className="rule" onSubmit={submit}>
      <p>
        Match{" "}
        <label>
          <span className="sr">Percent to match</span>
          <input id="match" name="match" type="number" min="1" max="10" step="0.5" defaultValue="2" required />
        </label>
        % of what Mom spends, up to $
        <label>
          <span className="sr">Most to spend each month, in dollars</span>
          <input id="cap" name="cap" type="number" min="1" max="20" defaultValue="5" required />
        </label>{" "}
        a month. Ignore any single purchase over $
        <label>
          <span className="sr">Largest purchase to match, in dollars</span>
          <input id="max" name="max" type="number" min="10" max="500" defaultValue="300" required className="wide" />
        </label>
        .
      </p>
      {busy ? (
        <button disabled>Setting it up on Stellar…</button>
      ) : (
        <>
          <button id="cross-chain">Pay from my wallet on another blockchain</button>
          <button id="deposit" className="plain">
            Put $20 of test money in now
          </button>
          <p className="hint">
            With the first choice, your dollars stay in your own wallet on Arc until Mom buys
            something. Each transfer takes about a minute.
          </p>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
