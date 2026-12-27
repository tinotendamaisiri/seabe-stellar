"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import deployment from "@/deployment.json";
import { offers } from "@/lib/amounts";
import { call } from "@/lib/device";
import { showUsd } from "@/lib/money";
import { NETWORK } from "@/lib/network";
import { QrCode } from "./QrCode";
import { useTask } from "./useTask";

type Props = {
  worker: { address: string; name: string; work: string; spot: string };
  /** The others at the same counter. */
  team: { address: string; name: string }[];
  currency: string;
  rates: Record<string, number>;
  street: string;
};

/** The client's side. No agent and no account: they pay, and the worker has it. */
export function TipForm({ worker, team, currency, rates, street }: Props) {
  const [money, setMoney] = useState(rates[currency] ? currency : "USD");
  const rate = rates[money] ?? 1;
  const choices = offers(rate);
  const [amount, setAmount] = useState<number>(choices[1]);
  const [isShared, setShared] = useState(false);
  const [paid, setPaid] = useState<{ url: string; text: string }>();
  const { busy, error, run } = useTask();
  const dollars = Math.round((amount / rate) * 100) / 100;
  const show = (value: number) =>
    new Intl.NumberFormat("en", { style: "currency", currency: money, minimumFractionDigits: 0 }).format(value);

  function pay(event: FormEvent) {
    event.preventDefault();
    run("Paying…", async () => {
      const workers = [worker, ...(isShared ? team : [])].map((w) => w.address);
      const { url } = await call<{ url: string }>("tips", "POST", { workers, dollars });
      const to = isShared ? `everyone at ${worker.spot || "the counter"}` : worker.name;
      setPaid({ url, text: `${show(amount)} is in the hands of ${to}.` });
    });
  }

  if (paid) {
    return (
      <section className="tip">
        <h1>Thank you.</h1>
        <p className="lead">{paid.text}</p>
        <p>
          <a href={paid.url}>See the payment on Stellar</a>
        </p>
        <div className="row">
          <button onClick={() => setPaid(undefined)}>Tip again</button>
          <Link className="button plain" href={`/s/${street}`}>
            Back to the street
          </Link>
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
          {busy ?? `Pay ${show(amount)} by test card`}
        </button>
        {money !== "USD" && (
          <p>
            {worker.name} receives {showUsd(dollars)}.
          </p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      <WalletWay address={worker.address} dollars={dollars} />
    </section>
  );
}

/** The same payment from the client's own Stellar wallet, without us in between. */
function WalletWay({ address, dollars }: { address: string; dollars: number }) {
  const query = new URLSearchParams({
    destination: address,
    amount: dollars.toFixed(2),
    asset_code: "TUSD",
    asset_issuer: deployment.issuer,
    network_passphrase: NETWORK,
  });
  // Wallets read %20, not a plus sign.
  const link = `web+stellar:pay?${query.toString().replaceAll("+", "%20")}`;
  return (
    <details>
      <summary>Pay from a Stellar wallet</summary>
      <QrCode text={link} label="Stellar payment request" />
      <p>
        <a href={link}>Open in a wallet</a> set to the test network. Lumens work too, because
        Stellar changes them into dollars on the way.
      </p>
      <p>
        Account <code>{address}</code>
      </p>
    </details>
  );
}
