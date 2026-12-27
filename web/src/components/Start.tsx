"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { act, call, type KnownStreet, newKeys, rememberStreet, streetsHere } from "@/lib/device";
import type { Person } from "@/lib/types";
import { useTask } from "./useTask";

const IDEAS = [
  "A petrol station and a hair salon on one road in Bulawayo",
  "A night market in Penang",
  "A taxi rank in Dakar and a bar in Lisbon",
];

const newStreet = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

/** A visitor describes a place, and it fills with people who work there. */
export function Start() {
  const router = useRouter();
  const { busy, error, run } = useTask();
  const [description, setDescription] = useState("");
  const [known, setKnown] = useState<KnownStreet[]>([]);
  useEffect(() => setKnown(streetsHere()), []);

  function fill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run("Thinking of people who work there…", async () => {
      const { people } = await call<{ people: Person[] }>("invent", "POST", { description });
      const street = newStreet();
      const addresses = newKeys(people.length);
      const joining = people.map((person, i) => ({ ...person, address: addresses[i] }));
      await run(`Opening accounts for ${people.map((p) => p.name).join(", ")}…`, async () => {
        await act({ kind: "join", street, people: joining });
        rememberStreet({ id: street, label: description });
        router.push(`/s/${street}`);
      });
    });
  }

  function empty() {
    const street = newStreet();
    rememberStreet({ id: street, label: "My own street" });
    router.push(`/s/${street}?add`);
  }

  return (
    <div className="start">
      <form onSubmit={fill}>
        <h2>
          <label htmlFor="description">
            Name any place <span className="soft">in the world</span>
          </label>
        </h2>
        <p>It fills with people who work there. Tip a few of them, then end their day.</p>
        <textarea
          id="description"
          name="description"
          rows={2}
          maxLength={400}
          required
          placeholder="Two barbers and a food stall on the same street in…"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="chips">
          {IDEAS.map((idea) => (
            <button key={idea} type="button" className="chip" onClick={() => setDescription(idea)}>
              {idea}
            </button>
          ))}
        </div>
        <div className="row">
          <button disabled={busy !== null}>Fill the street</button>
          <button type="button" className="plain" onClick={empty} disabled={busy !== null}>
            Start with only me
          </button>
        </div>
      </form>
      {busy && <p className="working" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {known.length > 0 && (
        <div>
          <h3>Your streets</h3>
          <ul>
            {known.map(({ id, label }) => (
              <li key={id}>
                <Link href={`/s/${id}`}>{label}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
