"use client";

import type { FormEvent } from "react";
import { act, call, openAbroad } from "@/lib/device";
import { limitsOf } from "@/lib/rules";
import type { Rules } from "@/lib/types";
import { readRules, RulesFields } from "./RulesFields";
import { useTask } from "./useTask";

type Props = { address: string; rules?: Rules; onChange: () => Promise<void> };

/** Sets or changes someone's rules. Those about money are signed for the contract on Stellar. */
export function RulesForm({ address, rules, onChange }: Props) {
  const { busy, error, run } = useTask();
  function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = readRules(new FormData(event.currentTarget));
    run("Signing your rules on Stellar…", async () => {
      await act({ kind: "limits", address, ...limitsOf(next) });
      await openAbroad(address, limitsOf(next));
      await call(`workers/${address}`, "PATCH", { rules: next }, address);
      await onChange();
    });
  }
  return (
    <form onSubmit={change}>
      <RulesFields rules={rules} />
      <button disabled={busy !== null}>{rules ? "Save my rules" : "Set my rules"}</button>
      {busy && <p className="working" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
