"use client";

import { type FormEvent, useState } from "react";
import type { Family } from "@/lib/family";
import { money } from "@/lib/format";

type Props = { family: Family; busy: boolean; onChange: (family: Family) => void };

/** Mom's side of the deal: she can go lower than the sponsor, never higher. */
export function MomsLimit({ family, busy, onChange }: Props) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const dollars = Number(new FormData(event.currentTarget).get("own"));
    setSaving(true);
    setSaved("");
    setError("");
    const response = await fetch("/api/limit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dollars }),
    });
    const body = await response.json().catch(() => ({}));
    if (response.ok) {
      onChange(body.family);
      setSaved(body.url);
    } else setError(body.error ?? "That didn’t work. Please try again.");
    setSaving(false);
  }

  return (
    <form className="limit" onSubmit={save}>
      <label htmlFor="own">Mom’s own monthly limit $</label>
      <input
        id="own"
        name="own"
        type="number"
        min="0"
        max={family.monthlyCap}
        step="0.5"
        defaultValue={family.memberCap ?? family.monthlyCap}
        required
      />
      <button className="plain" disabled={busy || saving}>
        {saving ? "Saving…" : "Save"}
      </button>
      <p className="quiet">
        Mom can go lower than your {money(family.monthlyCap)}, or stop with 0. She can’t go higher.{" "}
        {saved && (
          <a href={saved} target="_blank" rel="noreferrer">
            Saved on Stellar
          </a>
        )}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
