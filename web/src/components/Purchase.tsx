"use client";

import { type FormEvent, useState } from "react";
import { PEOPLE, type Person, PERSON_IDS } from "@/lib/people";
import { SAMPLES } from "@/lib/samples";

type Props = {
  busy: boolean;
  person: Person;
  onPerson: (person: Person) => void;
  onSend: (body: Record<string, unknown>) => void;
};

/** Any shop, anywhere: typed in, or read out of a payment message. */
export function Purchase({ busy, person, onPerson, onSend }: Props) {
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pasting) return onSend({ person, text });
    const form = new FormData(event.currentTarget);
    onSend({
      person,
      shop: form.get("shop"),
      place: form.get("place"),
      amount: Number(form.get("amount")),
      currency: String(form.get("currency")).toUpperCase(),
    });
  }

  return (
    <section className="paste">
      <h2>Who bought something?</h2>
      <div className="row" role="group" aria-label="Family member">
        {PERSON_IDS.map((id) => (
          <button key={id} type="button" className="plain" aria-pressed={id === person} onClick={() => onPerson(id)}>
            {PEOPLE[id]}
          </button>
        ))}
      </div>
      <form onSubmit={send}>
        {pasting ? (
          <>
            <label htmlFor="message">Payment message</label>
            <textarea
              id="message"
              rows={4}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste a message from a bank, card or mobile money"
              required
            />
            <div className="row">
              {SAMPLES.map((s) => (
                <button key={s.label} type="button" className="plain" onClick={() => setText(s.text())}>
                  {s.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="bill">
            <label className="wide">
              Any shop
              <input name="shop" minLength={2} maxLength={80} required autoComplete="off" />
            </label>
            <label className="wide">
              City or country
              <input name="place" maxLength={80} required autoComplete="off" />
            </label>
            <label>
              Amount
              <input name="amount" type="number" min="0.01" step="0.01" inputMode="decimal" required />
            </label>
            <label>
              Currency code
              <input name="currency" defaultValue="USD" pattern="[A-Za-z]{3}" title="Three letters, such as USD, AED or CNY" required />
            </label>
          </div>
        )}
        <div className="row">
          <button disabled={busy}>{busy ? "Working…" : "Give it to the agent"}</button>
          <button type="button" className="plain" onClick={() => setPasting(!pasting)}>
            {pasting ? "Type a shop instead" : "Paste a payment message instead"}
          </button>
        </div>
      </form>
      <p className="quiet">
        Nothing is prepared: the agent looks up every shop on the internet when you send it.
      </p>
    </section>
  );
}
