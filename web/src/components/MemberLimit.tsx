"use client";

import { type FormEvent, useState } from "react";
import type { Family, Member } from "@/lib/family";
import { money } from "@/lib/format";
import { PEOPLE } from "@/lib/people";

type Props = {
  family: Family;
  member: Member;
  busy: boolean;
  onChange: (family: Family) => void;
};

/** Each person can go lower than the pot's cap for themselves, never higher. */
export function MemberLimit({ family, member, busy, onChange }: Props) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const who = member.person === "you" ? "Your" : `${PEOPLE[member.person]}’s`;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const dollars = Number(new FormData(event.currentTarget).get("own"));
    setSaving(true);
    setSaved("");
    setError("");
    const response = await fetch("/api/limit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ person: member.person, dollars }),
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
      <label htmlFor="own">{who} own monthly limit $</label>
      <input
        id="own"
        name="own"
        type="number"
        min="0"
        max={family.monthlyCap}
        step="0.5"
        defaultValue={member.limit ?? family.monthlyCap}
        required
      />
      <button className="plain" disabled={busy || saving}>
        {saving ? "Saving…" : "Save"}
      </button>
      <p className="quiet">
        Anyone can go lower than the pot’s {money(family.monthlyCap)}, or stop with 0.{" "}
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
