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
          hararePercent: Number(form.get("harare")),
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
        % of what anyone in the family spends, up to $
        <label>
          <span className="sr">Most to spend each month, in dollars</span>
          <input id="cap" name="cap" type="number" min="1" max="20" defaultValue="5" required />
        </label>{" "}
        a month. Ignore any single purchase over $
        <label>
          <span className="sr">Largest purchase to match, in dollars</span>
          <input id="max" name="max" type="number" min="10" max="500" defaultValue="300" required className="wide" />
        </label>
        . Keep{" "}
        <label>
          <span className="sr">Percent of the monthly limit for shares in Harare</span>
          <input id="harare" name="harare" type="number" min="0" max="100" step="5" defaultValue="50" required className="wide" />
        </label>
        % of the limit for shares in Harare, and the rest for the rest of the world.
      </p>
      {busy ? (
        <button disabled>Setting it up on Stellar…</button>
      ) : (
        <>
          <button id="cross-chain">Pay from my wallet on another blockchain</button>
          <button id="deposit" className="plain">
            Try it with $20 of play money, Harare shares only
          </button>
          <p className="hint">
            With the first choice, your dollars stay in your own wallet on Arc until someone buys
            something. Each transfer takes about a minute.
          </p>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
