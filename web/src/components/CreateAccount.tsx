"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { accountsHere, act, newKeys, type OwnAccount, rememberAccount } from "@/lib/device";
import type { Reach } from "@/lib/types";
import { LimitFields, ReachField } from "./PersonFields";
import { useTask } from "./useTask";

/** One text for the agent, which the person can read and change later. */
const wishes = (goals: string, companies: string, likes: string) =>
  [
    goals,
    companies && `Companies I’d like to invest in: ${companies}`,
    likes && `What I like: ${likes}`,
  ]
    .filter(Boolean)
    .join("\n");

/** Someone who lives on tips opens an account. Its key is made on their device. */
export function CreateAccount() {
  const router = useRouter();
  const { busy, error, run } = useTask();
  const [mine, setMine] = useState<OwnAccount[]>([]);
  useEffect(() => setMine(accountsHere()), []);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name)).trim();
    run("Opening your account on Stellar…", async () => {
      const [address] = newKeys(1);
      const person = {
        address,
        name: text("name"),
        work: text("work"),
        where: text("where"),
        goals: wishes(text("goals"), text("companies"), text("likes")),
        reach: text("reach") as Reach,
        dailyMax: Number(form.get("dailyMax")),
        keep: Number(form.get("keep")),
        clockOut: text("clockOut"),
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
      await act({ kind: "join", people: [person] });
      rememberAccount({ address, name: person.name });
      router.push(`/w/${address}`);
    });
  }

  return (
    <div className="start">
      <form onSubmit={create}>
        <h2>
          Create your <span className="soft">tipping account</span>
        </h2>
        {mine.map(({ address, name }) => (
          <Link key={address} className="button plain" href={`/w/${address}`}>
            Open {name}’s account
          </Link>
        ))}
        <div className="pair">
          <label>
            Your name
            <input name="name" maxLength={40} required autoComplete="given-name" />
          </label>
          <label>
            What you do
            <input name="work" maxLength={60} required autoComplete="organization-title" placeholder="Barber" />
          </label>
        </div>
        <div className="pair">
          <label>
            Where you work
            <input name="where" maxLength={160} required autoComplete="off" placeholder="Boston, United States" />
          </label>
          <label>
            When you clock out
            <input name="clockOut" type="time" required />
          </label>
        </div>
        <label>
          Your financial goals
          <textarea name="goals" rows={2} maxLength={400} required placeholder="School fees in two years" />
        </label>
        <div className="pair">
          <label>
            Companies you’d like to invest in
            <input name="companies" maxLength={160} autoComplete="off" placeholder="Any you know" />
          </label>
          <label>
            What you like
            <input name="likes" maxLength={160} autoComplete="off" placeholder="Football, cooking, cars" />
          </label>
        </div>
        <small>
          Only your agent reads your goals and interests. Others see your name, work and city when
          your agents meet.
        </small>
        <details className="limits">
          <summary>Your agent’s limits</summary>
          <div>
            <LimitFields />
            <ReachField value="world" />
          </div>
        </details>
        <div className="row">
          <button disabled={busy !== null}>Create my account</button>
          <Link href="/sample">Just looking? See a sample street</Link>
        </div>
        {busy && <p className="working" role="status">{busy}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </div>
  );
}
