"use client";

import { type FormEvent, useEffect, useState } from "react";
import type { Family } from "@/lib/family";
import { FamilyView } from "./FamilyView";
import { Phone } from "./Phone";
import { RuleForm } from "./RuleForm";

const KEY = /#join=([\w-]+)/;

/** A link like /#join=… makes this device one family member's own. */
async function join(link: string) {
  const key = link.match(KEY)?.[1];
  if (!key) throw new Error("This isn’t a family link.");
  const response = await fetch("/api/keys", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key }),
  });
  if (!response.ok) throw new Error((await response.json()).error);
}

async function loadFamily(): Promise<Family | null> {
  const response = await fetch("/api/plan");
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()).family;
}

/** For the app on a phone, where a link can only be pasted. */
function JoinForm({ onJoined }: { onJoined: (family: Family | null) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** An Android phone's browser, and not yet our own app. */
  const [android, setAndroid] = useState(false);
  useEffect(() => setAndroid(/Android/.test(navigator.userAgent) && !("SeabePhone" in window)), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const link = String(new FormData(event.currentTarget).get("link"));
    setBusy(true);
    setError("");
    try {
      await join(link);
      onJoined(await loadFamily());
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="join" onSubmit={submit}>
      <label htmlFor="link">Does your family have a pot already? Paste your family link.</label>
      <div className="row">
        <input id="link" name="link" type="text" autoComplete="off" required />
        <button className="plain" disabled={busy}>
          Join
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {android && (
        <p>
          On this phone you can also{" "}
          <a href="/seabe.apk" download>
            download the Seabe app
          </a>
          , and paste the link there.
        </p>
      )}
    </form>
  );
}

export function App() {
  const [family, setFamily] = useState<Family | null>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const { hash } = location;
    if (KEY.test(hash)) history.replaceState(null, "", location.pathname);
    // A link that was switched off still leaves whatever this browser had.
    (KEY.test(hash) ? join(hash).catch(() => {}) : Promise.resolve())
      .then(loadFamily)
      .then(setFamily)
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
        {family === null && <JoinForm onJoined={setFamily} />}
        {family === undefined && !failed && <p className="quiet">Loading your family…</p>}
      </div>
      <Phone />
    </section>
  );
}
