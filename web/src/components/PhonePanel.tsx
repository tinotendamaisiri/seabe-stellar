"use client";

import { useEffect, useState } from "react";
import { PHONE_EVENT, phone, seenOn } from "@/lib/phone";
import { addDays, localToday } from "@/lib/usage";

type Props = { onReported: () => void };

/** Reads this phone and reports it, each time the app opens or comes back. */
export function PhonePanel({ onReported }: Props) {
  const [visit, setVisit] = useState(0);
  const [error, setError] = useState("");
  const bridge = phone()!;
  const allowed = bridge.isAllowed();

  useEffect(() => {
    const again = () => setVisit((n) => n + 1);
    window.addEventListener(PHONE_EVENT, again);
    return () => window.removeEventListener(PHONE_EVENT, again);
  }, []);

  useEffect(() => {
    if (!allowed) return;
    const today = localToday();
    const days = [addDays(today, -1), today];
    const post = (path: string, body: unknown) =>
      fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    async function report() {
      setError("");
      for (const date of days) {
        const apps = seenOn(bridge, date);
        if (apps.length === 0) continue;
        const response = await post("/api/report", { today, date, source: "phone", apps });
        if (!response.ok || (await response.text()).includes('"code":"Error"')) {
          throw new Error("This phone’s report didn’t arrive. Open Seabe again to retry.");
        }
        onReported();
      }
    }

    // The phone counts tokens only in the apps we name, so tell it which are AI.
    async function findAssistants() {
      const used = days.flatMap((date) => seenOn(bridge, date));
      const apps = [...new Map(used.map((u) => [u.storeId, { id: u.storeId, app: u.app }])).values()];
      const asked = `seabe-assistants-${apps.map((a) => a.id).sort().join()}`;
      if (apps.length === 0 || sessionStorage.getItem(asked)) return;
      const response = await post("/api/assistants", { apps });
      if (!response.ok) return;
      bridge.countIn(JSON.stringify((await response.json()).ids));
      sessionStorage.setItem(asked, "1");
    }

    report().catch((e: Error) => setError(e.message));
    findAssistants().catch(() => {});
  }, [allowed, visit]);

  if (!allowed) {
    return (
      <section className="use">
        <h2>Let Seabe see your screen time</h2>
        <p>
          Android keeps track of when each app is open. With your permission, Seabe reads that for
          every app on this phone. It sees the app’s name and the minutes, and nothing inside your
          apps.
        </p>
        <div>
          <button onClick={() => bridge.openSettings()}>Allow in settings</button>
        </div>
      </section>
    );
  }
  if (bridge.isCounting()) return error && <p className="error" role="alert">{error}</p>;
  return (
    <section className="use">
      {error && <p className="error" role="alert">{error}</p>}
      <h2>Count AI tokens too</h2>
      <p>
        AI chat apps don’t say how many tokens you use. Seabe can count them with Android’s
        accessibility service, which reads the text on the screen of your AI apps and of no other
        app. It keeps a number for each day. What you write and the answers are not saved and never
        leave this phone.
      </p>
      <div>
        <button onClick={() => bridge.openCounter()}>Agree and open settings</button>
      </div>
    </section>
  );
}
