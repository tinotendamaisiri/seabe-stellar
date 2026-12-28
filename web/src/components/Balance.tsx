"use client";

import { nextShift } from "@/lib/clock";
import { showLocal, showUsd } from "@/lib/money";
import type { AccountView } from "@/lib/types";

const when = (at: string) => new Date(at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });

/**
 * The money in the account, which opens to show where it came from. There is one
 * code for all jobs, so a tip counts for the job someone was at: the one they
 * clocked out of next.
 */
export function Balance({ view }: { view: AccountView }) {
  const { balance, me, history, shifts, zone, rates, abroad } = view;
  const invested = me.holdings.reduce((sum, { worth, paid }) => sum + (worth ?? paid), 0);
  const local = showLocal(balance, me.currency, rates);
  const tips = history.map((tip) => ({
    ...tip,
    job: (shifts.length > 0 && nextShift(shifts, zone, new Date(tip.at)).shift.work) || me.work,
  }));
  const jobs = [...new Set([...shifts.map((s) => s.work), ...tips.map((t) => t.job)])];
  const sumFor = (job: string) => tips.reduce((sum, tip) => sum + (tip.job === job ? tip.dollars : 0), 0);

  return (
    <details className="balance">
      <summary aria-label={`Balance ${showUsd(balance)}. Show where it came from.`}>
        <span className="sum" aria-live="polite">{showUsd(balance)}</span>
        <small>{local && `${local} · `}See where it came from</small>
      </summary>
      <dl>
        <div>
          <dt>Cash</dt>
          <dd>{showUsd(balance)}</dd>
        </div>
        <div>
          <dt>In shares</dt>
          <dd>{showUsd(invested)}</dd>
        </div>
        {abroad.map(({ from, dollars }) => (
          <div key={from}>
            <dt>{from === "Stellar" ? "Arrived from other chains" : `On ${from}`}</dt>
            <dd>{showUsd(dollars)}</dd>
          </div>
        ))}
      </dl>
      <h3>Tips this week</h3>
      <dl>
        {jobs.map((job) => (
          <div key={job}>
            <dt>{job}</dt>
            <dd>{showUsd(sumFor(job))}</dd>
          </div>
        ))}
      </dl>
      {tips.length > 0 && (
        <ul>
          {tips.map(({ dollars, at, job }, i) => (
            <li key={at + i}>
              <span>{showUsd(dollars)}</span>
              <small>
                {when(at)}
                {jobs.length > 1 && `, ${job}`}
              </small>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
