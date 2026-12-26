"use client";

import { useEffect, useState } from "react";
import type { Family } from "@/lib/family";
import { FamilyView } from "./FamilyView";
import { RuleForm } from "./RuleForm";
import { Shop } from "./Shop";

export function App() {
  const [family, setFamily] = useState<Family | null>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/plan")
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
        <h1>Wherever your family shops, they own a piece of it.</h1>
        <p className="lead">
          One pot for a family in different countries. When someone pays a shop, an AI agent finds
          out who owns it, moves the money to the blockchain where that share is sold, and buys them
          a small piece. A contract on Stellar holds the pot and keeps to your limits.
        </p>
        {failed && <p className="error">We can’t reach Stellar’s test network. Please reload the page.</p>}
        {family === null && <RuleForm onCreated={setFamily} />}
        {family === undefined && !failed && <p className="quiet">Loading your family…</p>}
      </div>
      <Shop />
    </section>
  );
}
