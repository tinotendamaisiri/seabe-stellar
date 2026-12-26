"use client";

import { type FormEvent, useState } from "react";
import type { Family } from "@/lib/family";

export function RuleForm({ onCreated }: { onCreated: (family: Family) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const number = (name: string) => Number(form.get(name));
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          centsPerHour: number("hour"),
          hoursPerDay: number("hours"),
          centsPerThousand: number("thousand"),
          tokensPerDay: number("tokens") * 1_000,
          monthlyCap: number("cap"),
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
        Every hour in an app puts{" "}
        <label>
          <span className="sr">Cents for an hour in an app</span>
          <input name="hour" type="number" min="1" max="500" defaultValue="30" required />
        </label>{" "}
        cents into its owner’s shares, for up to{" "}
        <label>
          <span className="sr">Hours that count for each app and day</span>
          <input name="hours" type="number" min="0.5" max="8" step="0.5" defaultValue="2" required />
        </label>{" "}
        hours a day. Every thousand AI tokens puts in{" "}
        <label>
          <span className="sr">Cents for a thousand AI tokens</span>
          <input name="thousand" type="number" min="0.01" max="10" step="0.01" defaultValue="1" required />
        </label>{" "}
        cent, for up to{" "}
        <label>
          <span className="sr">Thousands of tokens that count for each tool and day</span>
          <input name="tokens" type="number" min="1" max="10000" defaultValue="200" required />
        </label>{" "}
        thousand a day. All together, never more than $
        <label>
          <span className="sr">Most to invest each month, in dollars</span>
          <input name="cap" type="number" min="1" max="20" defaultValue="10" required />
        </label>{" "}
        a month.
      </p>
      <button disabled={busy}>{busy ? "Setting it up on Stellar…" : "Start the family pot"}</button>
      <p className="hint">
        Your dollars stay in your own wallet on Arc, another blockchain, until someone earns a share.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
