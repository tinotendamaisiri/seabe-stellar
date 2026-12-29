"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import { offers } from "@/lib/amounts";
import { call } from "@/lib/device";
import { showUsd } from "@/lib/money";
import { useTask } from "./useTask";

type Props = {
  worker: { address: string; name: string; work: string; spot: string };
  /** The others at the same counter. */
  team: { address: string; name: string }[];
  currency: string;
  rates: Record<string, number>;
  /** The made-up street this worker is on, if any. */
  street?: string;
  /** Whether Stripe's payment page is set up. If not, a built-in test card pays. */
  takesCards: boolean;
};

/** The client's side. No account, app or wallet: they pay with Apple Pay or a card, and the worker has it. */
export function TipForm({ worker, team, currency, rates, street, takesCards }: Props) {
  const [money, setMoney] = useState(rates[currency] ? currency : "USD");
  const rate = rates[money] ?? 1;
  const choices = offers(rate);
  const [amount, setAmount] = useState<number>(choices[1]);
  const [isShared, setShared] = useState(false);
  const [paid, setPaid] = useState<{ url?: string; text: string }>();
  const { busy, error, run } = useTask();
  const dollars = Math.round((amount / rate) * 100) / 100;
  const show = (value: number) =>
    new Intl.NumberFormat("en", { style: "currency", currency: money, trailingZeroDisplay: "stripIfInteger" }).format(value);

  // Back from the payment page: now the worker gets it.
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("paid");
    if (!id) return;
    run("Handing over your tip…", async () => {
      const { url, dollars } = await call<{ url?: string; dollars: number }>("tips/checkout", "PUT", { id });
      history.replaceState(null, "", location.pathname);
      setPaid({ url, text: `Your ${showUsd(dollars)} tip has arrived.` });
    });
  }, [run]);

  function pay(event: FormEvent) {
    event.preventDefault();
    run("Paying…", async () => {
      const workers = [worker, ...(isShared ? team : [])].map((w) => w.address);
      const way = takesCards ? "tips/checkout" : "tips";
      const { url } = await call<{ url: string }>(way, "POST", { workers, dollars });
      if (takesCards) return location.assign(url);
      const to = isShared ? `everyone at ${worker.spot || "the counter"}` : worker.name;
      setPaid({ url, text: `${show(amount)} is in the hands of ${to}.` });
    });
  }

  if (paid) {
    return (
      <section className="tip">
        <h1>Thank you.</h1>
        <p className="lead">{paid.text}</p>
        {paid.url && (
          <p>
            <a href={paid.url}>See the payment</a>
          </p>
        )}
        <div className="row">
          <button onClick={() => setPaid(undefined)}>Tip again</button>
          {street && (
            <Link className="button plain" href={`/s/${street}`}>
              Back to the street
            </Link>
          )}
        </div>
      </section>
    );
  }
  return (
    <section className="tip">
      <h1>Tip {worker.name}</h1>
      <p className="lead">
        {worker.work}
        {worker.spot && `, ${worker.spot}`}
      </p>
      <form onSubmit={pay}>
        <fieldset className="choices">
          <legend>How much?</legend>
          {choices.map((choice) => (
            <button
              key={choice}
              type="button"
              aria-pressed={amount === choice}
              onClick={() => setAmount(choice)}
            >
              {show(choice)}
            </button>
          ))}
        </fieldset>
        <div className="pair">
          <label>
            Another amount
            <input
              type="number"
              min={0.01 * rate}
              max={500 * rate}
              step="any"
              value={amount || ""}
              onChange={(e) => setAmount(Number(e.target.value))}
              required
            />
          </label>
          <label>
            Your money
            <select
              value={money}
              onChange={(e) => {
                setMoney(e.target.value);
                setAmount(offers(rates[e.target.value] ?? 1)[1]);
              }}
            >
              {(Object.keys(rates).length > 0 ? Object.keys(rates) : ["USD"]).sort().map((code) => (
                <option key={code}>{code}</option>
              ))}
            </select>
          </label>
        </div>
        {team.length > 0 && (
          <label className="check">
            <input type="checkbox" checked={isShared} onChange={(e) => setShared(e.target.checked)} />
            Share it with {team.map((t) => t.name).join(", ")}
          </label>
        )}
        <button disabled={busy !== null || !(dollars >= 0.01)}>
          {busy ?? `Pay ${show(amount)} by ${takesCards ? "Apple Pay or card" : "test card"}`}
        </button>
        {money !== "USD" && (
          <p>
            {worker.name} receives {showUsd(dollars)}.
          </p>
        )}
        <small>This is a test. Your own card isn’t charged.</small>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </section>
  );
}
