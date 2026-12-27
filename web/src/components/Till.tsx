"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { call } from "@/lib/device";
import { showLocal, showUsd } from "@/lib/money";
import { useTask } from "./useTask";

type Props = {
  street: string;
  workers: { address: string; name: string; spot: string; currency: string }[];
  rates: Record<string, number>;
};

const PERCENTAGES = [5, 10, 15, 20];

/** A shop's card machine. The bill is the shop's, the tip goes straight to whoever served. */
export function Till({ street, workers, rates }: Props) {
  const spots = [...new Set(workers.map((w) => w.spot))];
  const [spot, setSpot] = useState(spots[0]);
  const team = workers.filter((w) => w.spot === spot);
  const [served, setServed] = useState<string[]>(team.slice(0, 1).map((w) => w.address));
  const [bill, setBill] = useState("");
  const [percent, setPercent] = useState(10);
  const [done, setDone] = useState<{ url: string; text: string }>();
  const { busy, error, run } = useTask();

  if (workers.length === 0) return <p className="page">Nobody works on this street yet.</p>;
  const { currency } = team[0];
  const rate = rates[currency] ?? 1;
  const money = rates[currency] ? currency : "USD";
  const tip = (Number(bill) * percent) / 100;
  const dollars = Math.round((tip / rate) * 100) / 100;
  const show = (value: number) => showLocal(value / rate, money, rates) || showUsd(value);
  const names = team.filter((w) => served.includes(w.address)).map((w) => w.name);

  const move = (next: string) => {
    setSpot(next);
    setServed(workers.filter((w) => w.spot === next).slice(0, 1).map((w) => w.address));
  };
  const toggle = (address: string) =>
    setServed(served.includes(address) ? served.filter((a) => a !== address) : [...served, address]);

  function pay(event: FormEvent) {
    event.preventDefault();
    run("Hold the card…", async () => {
      const { url } = await call<{ url: string }>("tips", "POST", { workers: served, dollars });
      setDone({ url, text: `${show(tip)} went to ${names.join(" and ")}.` });
      setBill("");
    });
  }

  return (
    <section className="tip">
      <h1>Card machine</h1>
      <form onSubmit={pay}>
        {spots.length > 1 && (
          <label>
            Which counter?
            <select value={spot} onChange={(e) => move(e.target.value)}>
              {spots.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        )}
        <fieldset className="choices">
          <legend>Who served?</legend>
          {team.map(({ address, name }) => (
            <button
              key={address}
              type="button"
              aria-pressed={served.includes(address)}
              onClick={() => toggle(address)}
            >
              {name}
            </button>
          ))}
        </fieldset>
        <label>
          Bill in {money}
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            required
            value={bill}
            onChange={(e) => setBill(e.target.value)}
          />
        </label>
        <fieldset className="choices">
          <legend>Tip</legend>
          {PERCENTAGES.map((p) => (
            <button key={p} type="button" aria-pressed={percent === p} onClick={() => setPercent(p)}>
              {p}%
            </button>
          ))}
        </fieldset>
        <button disabled={busy !== null || served.length === 0 || !(dollars >= 0.01)}>
          {busy ?? (tip > 0 ? `Tap the test card: ${show(tip)} tip` : "Tap the test card")}
        </button>
        {served.length > 1 && <p>The tip is split evenly between {names.join(" and ")}.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {done && (
          <p role="status">
            {done.text} <a href={done.url}>See it on Stellar</a>
          </p>
        )}
      </form>
      <p>
        <Link href={`/s/${street}`}>Back to the street</Link>
      </p>
    </section>
  );
}
