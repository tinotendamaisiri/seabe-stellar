"use client";

import { useEffect, useState } from "react";
import type { Person } from "@/lib/people";
import { phone } from "@/lib/phone";

type Props = { planId: number; person: Person; onReported: () => void };

/** Sets up the counting on this phone. After that it reports by itself. */
export function PhonePanel({ planId, person, onReported }: Props) {
  const [visit, setVisit] = useState(0);
  const [reporting, setReporting] = useState(false);
  const [error, setError] = useState("");
  const bridge = phone()!;
  const allowed = bridge.isAllowed();
  const iPhone = bridge.kind === "iPhone";

  useEffect(() => {
    const again = () => setVisit((n) => n + 1);
    const reported = ({ detail }: CustomEvent<string>) => {
      setReporting(false);
      setError(detail);
      onReported();
    };
    window.addEventListener("seabe-phone", again);
    window.addEventListener("seabe-reported", reported);
    return () => {
      window.removeEventListener("seabe-phone", again);
      window.removeEventListener("seabe-reported", reported);
    };
  }, []);

  useEffect(() => {
    if (!allowed) return;
    async function report() {
      if (!bridge.isConnected(planId)) {
        const response = await fetch("/api/keys", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ person, kind: "source", name: iPhone ? "iPhone" : "Android phone" }),
        });
        if (!response.ok) throw new Error("This phone couldn’t connect. Open Seabe again to retry.");
        bridge.connect(planId, (await response.json()).key);
      }
      setReporting(true);
      bridge.report();
    }
    report().catch((e: Error) => setError(e.message));
  }, [allowed, visit, planId, iPhone]);

  if (!allowed) {
    return (
      <section className="use phone">
        <h2>Let Seabe see your screen time</h2>
        <p>
          {iPhone ? "Screen Time" : "Android"} keeps track of when each app is open. With your
          permission, Seabe reads that for every app on this phone{iPhone && " and the websites you visit"}.
          It sees the name and the minutes, and nothing inside your apps.
        </p>
        {error && <p className="error" role="alert">{error}</p>}
        <div>
          <button onClick={() => bridge.openSettings()}>{iPhone ? "Allow Screen Time" : "Allow in settings"}</button>
        </div>
      </section>
    );
  }
  const accounts = Object.entries(JSON.parse(bridge.accounts()) as Record<string, boolean>);
  return (
    <section className="use phone">
      <h2>This phone</h2>
      <p>{reporting ? "Sending what this phone saw…" : "It reports about once an hour, even when Seabe is closed."}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <h3>AI accounts</h3>
      <p>
        Sign in on the maker’s own page, and Seabe counts your chats from every device. The sign-in
        and the chats stay on this phone. Only the number is sent.
      </p>
      <div className="row">
        {accounts.map(([app, connected]) => (
          <button key={app} className="plain" onClick={() => bridge.openAccount(app)}>
            {connected ? `${app} is connected` : `Connect ${app}`}
          </button>
        ))}
      </div>
      {!bridge.isCounting() && (
        <>
          <h3>Other AI apps, and websites</h3>
          <p>
            Seabe can count these with Android’s accessibility service. It reads the text on the
            screen of your AI apps, and the address bar of your browsers, except in private tabs. It
            sees no other app. It keeps numbers and the names of sites. What you write, the answers
            and the pages are not saved and never leave this phone.
          </p>
          <div>
            <button onClick={() => bridge.openCounter()}>Agree and open settings</button>
          </div>
        </>
      )}
    </section>
  );
}
