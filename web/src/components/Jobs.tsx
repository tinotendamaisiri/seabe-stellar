"use client";

import { type FormEvent, useState } from "react";
import { call } from "@/lib/device";
import type { Shift } from "@/lib/types";
import { Suggest } from "./Suggest";
import { useTask } from "./useTask";

const MOST = 3;

type Props = { address: string; shifts: Shift[]; onChange: () => Promise<void> };

/** Changes what someone does and when they clock out. Having two jobs is common. */
export function Jobs({ address, shifts, onChange }: Props) {
  const [rows, setRows] = useState<(Shift & { key: number })[]>(shifts.map((shift, key) => ({ ...shift, key })));
  const { busy, error, run } = useTask();

  const add = () => setRows([...rows, { work: "", where: "", clockOut: "", key: Date.now() }]);
  const change = (key: number, next: Partial<Shift>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...next } : row)));

  function save(event: FormEvent) {
    event.preventDefault();
    const changed = rows.map(({ key: _, ...shift }) => shift);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    run("Saving…", async () => {
      await call(`workers/${address}`, "PATCH", { shifts: changed, zone }, address);
      await onChange();
    });
  }

  return (
    <form className="jobs" onSubmit={save}>
      {rows.map(({ key, work, where, clockOut }) => (
        <fieldset key={key}>
          <label>
            What you do
            <input value={work} maxLength={60} required onChange={(e) => change(key, { work: e.target.value })} />
          </label>
          <label>
            Where you work
            <Suggest from="places" value={where} onChange={(next) => change(key, { where: next })} required />
          </label>
          <label>
            Clock out
            <input
              type="time"
              value={clockOut}
              required
              onChange={(e) => change(key, { clockOut: e.target.value })}
            />
          </label>
          {rows.length > 1 && (
            <button type="button" className="plain" onClick={() => setRows(rows.filter((row) => row.key !== key))}>
              Remove
            </button>
          )}
        </fieldset>
      ))}
      <div className="row">
        <button disabled={busy !== null}>{busy ?? "Save"}</button>
        {rows.length < MOST && (
          <button type="button" className="plain" onClick={add}>
            Add another job
          </button>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
