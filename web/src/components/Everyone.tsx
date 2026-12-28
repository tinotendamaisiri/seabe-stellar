"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CHAINS, WAYS } from "@/lib/chains";
import { call } from "@/lib/device";
import { explorerAccount, shortWallet } from "@/lib/explorer";
import { showTiny } from "@/lib/fees";
import { countOf, showUsd } from "@/lib/money";
import type { Proof, Row } from "@/lib/types";
import { useMine } from "./useMine";

/** How many moves show before someone asks for the rest. */
const FIRST = 40;

const row = ({ id, work, city, country, wallet, dollars, from, way, why, sent, landed, share, fees }: Row) => (
  <li key={id}>
    <p>
      {work}, {city}, {country} <a href={explorerAccount(wallet)} target="_blank" rel="noopener">{shortWallet(wallet)}</a>
    </p>
    <p>
      {showUsd(dollars)} from {CHAINS[from].name} over {WAYS[way]}
      {share && ` into ${share.name}`}
    </p>
    <span>
      <a href={sent} target="_blank" rel="noopener">Sent</a>
      {landed && <a href={landed} target="_blank" rel="noopener">Arrived</a>}
      {share && <a href={share.url} target="_blank" rel="noopener">Bought</a>}
    </span>
    {fees && (
      <small>
        Fees: {showTiny(fees.taken)} from the person. Seabe paid {showTiny(fees.sending)} to send,{" "}
        {showTiny(fees.message)} for the message, {showTiny(fees.receiving)} to receive
        {share?.fee !== undefined && `, ${showTiny(share.fee)} to buy`}.
      </small>
    )}
    {why && <blockquote>Why {WAYS[way]}: {why}</blockquote>}
  </li>
);

/** What everybody invested in and how the money got there, for anyone who is logged in. */
export function Everyone() {
  const mine = useMine();
  const [proof, setProof] = useState<Proof>();
  const [failed, setFailed] = useState("");
  useEffect(() => {
    if (!mine) return;
    call<Proof>(`accounts/${mine}/everyone`, "GET", undefined, mine)
      .then(setProof)
      .catch((error: Error) => setFailed(error.message));
  }, [mine]);

  if (!mine) {
    return (
      <section className="tip">
        <h1>Log in to see what people invest in</h1>
        <div className="row">
          <Link className="button" href="/login">Log in</Link>
          <Link className="button plain" href="/#try">Create your account</Link>
        </div>
      </section>
    );
  }
  if (failed) return <p className="page error" role="alert">{failed}</p>;
  if (!proof) return <p className="page working" role="status">Reading the contracts…</p>;

  const { rows, own = [], contracts, accounts, shares } = proof;
  const done = rows.filter((one) => !one.refused);
  const refused = rows.filter((one) => one.refused);
  const picked = done.filter(({ why }) => why);
  const earlier = done.filter(({ why }) => !why);
  const totals = [
    { label: "accounts", value: accounts.toLocaleString("en-US") },
    { label: "countries", value: String(new Set(rows.map(({ country }) => country)).size) },
    { label: "routes to Stellar", value: String(new Set(contracts.map(({ from, way }) => `${from} ${way}`)).size) },
    { label: "moved", value: showUsd(contracts.reduce((sum, { dollars }) => sum + dollars, 0)) },
  ];

  return (
    <div className="proofs-page">
      <h1>What people invest in</h1>
      <p className="lead">Their agents decide what to buy and how the money gets there. Each person’s rules hold.</p>
      <dl className="totals">
        {totals.map(({ label, value }) => (
          <div key={label}>
            <dd>{value}</dd>
            <dt>{label}</dt>
          </div>
        ))}
      </dl>
      <p>
        Counted from Seabe’s contracts:{" "}
        {contracts.map(({ url, from, way, moves, isEarlier }) => (
          <a key={url + way} href={url} target="_blank" rel="noopener">
            {CHAINS[from].name} over {WAYS[way]}, {countOf(moves, "move", "moves")}
            {isEarlier && " in an earlier contract"}
          </a>
        ))}
      </p>

      <Moves title="Your money" rows={own.filter((one) => !one.refused)} />

      <section>
        <h2>Shares</h2>
        <ul>
          {shares.map(({ name, people, dollars, url }) => (
            <li key={name}>
              <p><strong>{name}</strong></p>
              <p>{showUsd(dollars)} from {countOf(people, "person", "people")}</p>
              <span><a href={url} target="_blank" rel="noopener">Latest purchase</a></span>
            </li>
          ))}
        </ul>
      </section>

      {refused.length > 0 && (
        <section>
          <h2>Held back by the rules</h2>
          <ul>
            {refused.map(({ id, work, country, sent, refused }) => (
              <li key={id} className="held">
                <p>
                  {work}, {country}: limit <strong>{showUsd(refused!.left)}</strong>, minimum investment{" "}
                  <strong>{showUsd(refused!.asked)}</strong>. Refused, and the money stayed put.
                </p>
                <span><a href={sent} target="_blank" rel="noopener">See the refusal</a></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Moves title="The agent picked the route" rows={picked} />
      <Moves title="Earlier moves, on a route that we set" rows={earlier} />
    </div>
  );
}

function Moves({ title, rows }: { title: string; rows: Row[] }) {
  if (rows.length === 0) return null;
  return (
    <section>
      <h2>{title}</h2>
      <ul>{rows.slice(0, FIRST).map(row)}</ul>
      {rows.length > FIRST && (
        <details>
          <summary>{(rows.length - FIRST).toLocaleString("en-US")} more</summary>
          <ul>{rows.slice(FIRST).map(row)}</ul>
        </details>
      )}
    </section>
  );
}
