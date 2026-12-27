"use client";

import type { FormEvent } from "react";
import { act, newKeys } from "@/lib/device";
import type { Reach } from "@/lib/types";
import { GoalsField, LimitFields, ReachField } from "./PersonFields";
import { useTask } from "./useTask";

/** Someone new starts working on this street. Their key is made on this device. */
export function AddWorker({ street, onAdded }: { street: string; onAdded: () => Promise<void> }) {
  const { busy, error, run } = useTask();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name)).trim();
    run("Opening the account on Stellar…", async () => {
      const [address] = newKeys(1);
      const person = {
        address,
        name: text("name"),
        work: text("work"),
        where: text("where"),
        goals: text("goals"),
        reach: text("reach") as Reach,
        dailyMax: Number(form.get("dailyMax")),
        keep: Number(form.get("keep")),
      };
      await act({ kind: "join", street, people: [person] });
      await onAdded();
    });
  }

  return (
    <form className="panel" onSubmit={submit}>
      <div className="pair">
        <label>
          Name
          <input name="name" maxLength={40} required autoComplete="off" />
        </label>
        <label>
          Work
          <input name="work" maxLength={60} required autoComplete="off" placeholder="Petrol attendant" />
        </label>
      </div>
      <label>
        Where do you work?
        <input
          name="where"
          maxLength={160}
          required
          autoComplete="off"
          placeholder="The business, the street and the city"
        />
      </label>
      <GoalsField />
      <ReachField />
      <LimitFields />
      <div className="row">
        <button disabled={busy !== null}>Add to the street</button>
      </div>
      {busy && <p className="working" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
