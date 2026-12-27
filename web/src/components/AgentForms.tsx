"use client";

import { type FormEvent, useState } from "react";
import { act, call, phoneLink } from "@/lib/device";
import type { PrivateView, Reach } from "@/lib/types";
import { GoalsField, LimitFields, ReachField } from "./PersonFields";
import { QrCode } from "./QrCode";
import type { usePrivate } from "./usePrivate";

type Props = Pick<ReturnType<typeof usePrivate>, "busy" | "run" | "load"> & { address: string; view: PrivateView };

/** What the agent works towards, whom it meets, and the AI it thinks with. */
export function WishesForm({ address, view, reach, busy, run, load }: Props & { reach: Reach }) {
  function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const changes = Object.fromEntries(new FormData(event.currentTarget));
    run("Telling the agent…", async () => {
      await call(`workers/${address}`, "PATCH", changes, address);
      await load();
    });
  }

  return (
    <form onSubmit={change}>
      <GoalsField value={view.goals} />
      {view.mandate && (
        <p>
          Your words stay with your agent. This is all it took to the last table: <q>{view.mandate}</q>
        </p>
      )}
      <label>
        The AI your agent thinks with
        <select name="model" defaultValue={view.model}>
          {view.models.map(({ id, name, maker }) => (
            <option key={id} value={id}>
              {maker ? `${name}, by ${maker}` : name}
            </option>
          ))}
        </select>
      </label>
      <ReachField value={reach} />
      <button disabled={busy !== null}>Save</button>
    </form>
  );
}

/** The most the agent may spend, which the contract on Stellar enforces. */
export function LimitsForm({ address, view, busy, run, load }: Props) {
  function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [dailyMax, keep] = [Number(form.get("dailyMax")), Number(form.get("keep"))];
    run("Changing the limits on Stellar…", async () => {
      await act({ kind: "limits", address, dailyMax, keep });
      await load();
    });
  }

  return (
    <form onSubmit={change}>
      <LimitFields dailyMax={view.dailyMax} keep={view.keep} />
      <button disabled={busy !== null}>Sign the new limits</button>
    </form>
  );
}

/** Hands the account to a second phone of the same person. */
export function OtherPhone({ page, address }: { page: string; address: string }) {
  const [link, setLink] = useState("");
  if (!link) {
    return (
      <button type="button" className="plain" onClick={() => setLink(phoneLink(page, address))}>
        Use on another phone
      </button>
    );
  }
  return (
    <div>
      <h4>Scan this with the other phone</h4>
      <QrCode text={link} label="Code that hands this account to another phone" />
      <p>Whoever scans it holds the account, so show it to nobody else.</p>
    </div>
  );
}
