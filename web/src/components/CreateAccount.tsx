"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import { act, keep, newKeys, notePasskey, openAbroad, rememberAccount } from "@/lib/device";
import { makePasskey } from "@/lib/passkey";
import { limitsOf } from "@/lib/rules";
import type { Reach } from "@/lib/types";
import { LogIn } from "./LogIn";
import { ReachField } from "./PersonFields";
import { readRules, RulesFields } from "./RulesFields";
import { Suggest } from "./Suggest";
import { useTask } from "./useTask";

/** One text for the agent, which the person can read and change later. */
const wishes = (goals: string, likes: string) =>
  [goals, likes && `What I like: ${likes}`].filter(Boolean).join("\n");

/** Someone who lives on tips opens an account. Its key is made on their device. */
export function CreateAccount() {
  const router = useRouter();
  const { busy, error, run } = useTask();
  const [where, setWhere] = useState("");
  // A second try, after a failure, opens the account under the same key.
  const own = useRef<string>(undefined);

  /** From a passkey, so that they can log in anywhere. Otherwise the key lives on this device only. */
  async function makeKey(name: string): Promise<string> {
    const key = await makePasskey(name);
    if (!key) return newKeys(1)[0];
    keep([key]);
    notePasskey(key.publicKey());
    return key.publicKey();
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name)).trim();
    run("Opening your account on Stellar…", async () => {
      const address = (own.current ??= await makeKey(text("name")));
      const rules = readRules(form);
      const person = {
        address,
        name: text("name"),
        work: text("work"),
        where: where.trim(),
        goals: wishes(text("goals"), text("likes")),
        reach: text("reach") as Reach,
        rules,
        ...limitsOf(rules),
        clockOut: text("clockOut"),
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
      await act({ kind: "join", people: [person] });
      // The account works without this. The dashboard tries again if it fails now.
      await openAbroad(address, limitsOf(rules)).catch(console.error);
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
        <div className="pair">
          <label>
            Your name
            <input name="name" maxLength={40} required autoComplete="given-name" />
          </label>
          <label>
            What you do
            <input name="work" maxLength={60} required autoComplete="organization-title" placeholder="Waiter" />
          </label>
        </div>
        <div className="pair">
          <label>
            Where you work
            <Suggest from="places" name="where" value={where} onChange={setWhere} required placeholder="New York" />
          </label>
          <label>
            When you clock out
            <input name="clockOut" type="time" required />
          </label>
        </div>
        <label>
          Your financial goals
          <textarea name="goals" rows={2} maxLength={400} required placeholder="Saving for college" />
        </label>
        <label>
          What you like
          <input name="likes" maxLength={160} autoComplete="off" placeholder="Football, cooking, cars" />
        </label>
        <small>
          Only your agent reads your goals and interests. Others see your name, work and city when
          your agents meet.
        </small>
        <section className="rules">
          <h3>Your rules</h3>
          <p>Your agent can only invest inside them.</p>
          <RulesFields />
        </section>
        <ReachField value="world" />
        <div className="row center">
          <button disabled={busy !== null}>Create my account</button>
          <LogIn className="button plain" />
        </div>
        <small className="center">No password. You log in with your face or fingerprint.</small>
        {busy && <p className="working" role="status">{busy}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </div>
  );
}
