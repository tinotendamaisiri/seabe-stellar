"use client";

import { useEffect, useState } from "react";
import { PHONE_EVENT, phone, type PhoneUsage, usedOn } from "@/lib/phone";
import { addDays, amountOf } from "@/lib/usage";

type Props = { planId: number; busy: boolean; onUse: (usages: PhoneUsage[]) => void };

/** Yesterday is complete, so its longest apps are settled without being asked. */
const AUTOMATIC = 3;

export function PhonePanel({ planId, busy, onUse }: Props) {
  const [, look] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const bridge = phone()!;
  const allowed = bridge.isAllowed();
  const today = bridge.today();
  const yesterday = addDays(today, -1);

  useEffect(() => {
    const again = () => look((n) => n + 1);
    window.addEventListener(PHONE_EVENT, again);
    return () => window.removeEventListener(PHONE_EVENT, again);
  }, []);

  useEffect(() => {
    if (!allowed) return;
    const done = `seabe-settled-${planId}`;
    if (localStorage.getItem(done) === yesterday) return;
    const longest = usedOn(bridge, yesterday).slice(0, AUTOMATIC);
    localStorage.setItem(done, yesterday);
    if (longest.length > 0) onUse(longest);
  }, [allowed, planId, yesterday]);

  // The phone counts tokens only in the apps we name, so tell it which are AI.
  useEffect(() => {
    if (!allowed) return;
    const recent = [today, yesterday].flatMap((day) => usedOn(bridge, day));
    const apps = [...new Map(recent.map((u) => [u.storeId, { id: u.storeId, app: u.app }])).values()];
    const known = `seabe-assistants-${apps.map((a) => a.id).sort().join()}`;
    const saved = sessionStorage.getItem(known);
    if (saved) return;
    fetch("/api/assistants", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apps }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!body) return;
        bridge.countIn(JSON.stringify(body.ids));
        sessionStorage.setItem(known, "1");
      })
      .catch(() => {});
  }, [allowed, today]);

  if (!allowed) {
    return (
      <section className="use">
        <h2>Let Seabe see your screen time</h2>
        <p>
          Android keeps track of how long each app is open. With your permission, Seabe reads those
          numbers for every app on this phone. It sees the app’s name and the minutes, and nothing
          inside your apps.
        </p>
        <div>
          <button onClick={() => bridge.openSettings()}>Allow in settings</button>
        </div>
      </section>
    );
  }

  const lists = [
    { title: "Today so far", usages: usedOn(bridge, today) },
    { title: "Yesterday", usages: usedOn(bridge, yesterday) },
  ];
  return (
    <section className="use">
      <h2>What you used</h2>
      {lists.map(({ title, usages }) => (
        <div key={title} className="day">
          <h3>{title}</h3>
          {usages.length === 0 && <p className="quiet">Nothing yet</p>}
          <ul>
            {(showAll ? usages : usages.slice(0, 6)).map((u) => (
              <li key={u.storeId}>
                <span>
                  <strong>{u.app}</strong> {amountOf(u)}
                </span>
                <button className="plain" disabled={busy} onClick={() => onUse([u])}>
                  Invest
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="row">
        <button className="plain" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show fewer apps" : "Show every app"}
        </button>
      </div>
      {!bridge.isCounting() && (
        <div className="offer">
          <h3>Count AI tokens too</h3>
          <p>
            AI chat apps don’t say how many tokens you use. Seabe can count them with Android’s
            accessibility service, which reads the text on the screen of your AI apps and of no other
            app. It keeps a number for each day. What you write and the answers are not saved and
            never leave this phone.
          </p>
          <button onClick={() => bridge.openCounter()}>Agree and open settings</button>
        </div>
      )}
    </section>
  );
}
