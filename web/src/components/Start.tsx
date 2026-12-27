"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { act, call, type KnownStreet, newKeys, rememberStreet, streetsHere } from "@/lib/device";
import type { Person } from "@/lib/types";
import { useTask } from "./useTask";

const newStreet = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

/** A visitor describes a place, and it fills with people who work there. */
export function Start() {
  const router = useRouter();
  const { busy, error, run } = useTask();
  const [known, setKnown] = useState<KnownStreet[]>([]);
  useEffect(() => setKnown(streetsHere()), []);

  function fill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const description = String(new FormData(event.currentTarget).get("description")).trim();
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
        <label htmlFor="description">Try it with any place in the world</label>
        <textarea
          id="description"
          name="description"
          rows={2}
          maxLength={400}
          required
          placeholder="A petrol station and a hair salon on the same road in Bulawayo, and a bar in Lisbon"
        />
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
          <h2>Your streets</h2>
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
