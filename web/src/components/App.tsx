"use client";

import { useEffect, useState } from "react";
import type { Family } from "@/lib/family";
import { FamilyView } from "./FamilyView";
import { Phone } from "./Phone";
import { RuleForm } from "./RuleForm";

/** A link like /#join=… makes this phone one family member's own. */
async function joinFromLink() {
  const pass = location.hash.match(/^#join=(.+)$/)?.[1];
  if (!pass) return;
  history.replaceState(null, "", location.pathname);
  await fetch("/api/pass", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pass }),
  });
}

export function App() {
  const [family, setFamily] = useState<Family | null>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    joinFromLink()
      .then(() => fetch("/api/plan"))
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(({ family }) => setFamily(family))
      .catch(() => setFailed(true));
  }, []);

  if (family) {
    return <FamilyView family={family} onChange={setFamily} onRestart={() => setFamily(null)} />;
  }
  return (
    <section className="hero">
      <div>
        <h1>Own a piece of what you can’t put down.</h1>
        <p className="lead">
          TikTok, WhatsApp, ChatGPT: they earn from every minute and token you give them. Seabe turns
          that same time into shares in the companies behind them, for your whole family, from one
          pot on Stellar.
        </p>
        {failed && <p className="error">We can’t reach Stellar’s test network. Please reload the page.</p>}
        {family === null && <RuleForm onCreated={setFamily} />}
        {family === undefined && !failed && <p className="quiet">Loading your family…</p>}
      </div>
      <Phone />
    </section>
  );
}
