"use client";

import { useEffect, useState } from "react";
import { PEOPLE, type Person } from "@/lib/people";
import { addDays, amountOf, type Kind, localToday } from "@/lib/usage";

type Total = { name: string; kind: Kind; units: number; counted: number };
type Props = {
  planId: number;
  person: Person;
  busy: boolean;
  /** Goes up when a device has reported. */
  version: number;
  onClose: (date: string) => void;
};

/** Someone's day with every device added together. */
export function DayPanel({ planId, person, busy, version, onClose }: Props) {
  const today = localToday();
  const yesterday = addDays(today, -1);
  const [days, setDays] = useState<Record<string, Total[]>>({});

  useEffect(() => {
    if (busy) return;
    let current = true;
    setDays({});
    for (const date of [today, yesterday]) {
      fetch(`/api/day?${new URLSearchParams({ person, date })}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then(({ totals }) => current && setDays((all) => ({ ...all, [date]: totals })))
        .catch(() => {});
    }
    return () => {
      current = false;
    };
  }, [person, today, yesterday, busy, version]);

  const open = (days[yesterday] ?? []).some((t) => t.units > t.counted);

  // Yesterday is over, so the agent settles it without being asked.
  useEffect(() => {
    const done = `seabe-closed-${planId}-${person}`;
    if (busy || !open || localStorage.getItem(done) === yesterday) return;
    localStorage.setItem(done, yesterday);
    onClose(yesterday);
  }, [planId, person, yesterday, busy, open]);

  return (
    <section className="use days">
      <h2>{person === "you" ? "Your" : `${PEOPLE[person]}’s`} days</h2>
      {[
        { title: "Today so far", date: today },
        { title: "Yesterday", date: yesterday },
      ].map(({ title, date }) => (
        <div key={date} className="day">
          <h3>{title}</h3>
          {!days[date] && <p className="quiet">Adding up every device…</p>}
          {days[date]?.length === 0 && <p className="quiet">Nothing reported</p>}
          <ul>
            {days[date]?.map((t) => (
              <li key={t.name + t.kind}>
                <span>
                  <strong>{t.name}</strong> {amountOf(t)}
                </span>
                {t.counted > 0 && <span className="quiet">Counted</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {open && (
        <div>
          <button disabled={busy} onClick={() => onClose(yesterday)}>
            Invest yesterday
          </button>
        </div>
      )}
      <p className="quiet">
        Today becomes shares tomorrow morning, once every device has reported. A minute on two
        screens counts once.
      </p>
    </section>
  );
}
