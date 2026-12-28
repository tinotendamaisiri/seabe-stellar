import type { Metadata } from "next";
import { CHAINS } from "@/lib/chains";
import { explorerAccount, shortWallet } from "@/lib/explorer";
import { showUsd } from "@/lib/money";
import { readProof, type Row } from "@/lib/proof";

export const metadata: Metadata = { title: "Proof | Seabe" };
/** Read again from the chains at most once a minute, however many people look. */
export const revalidate = 60;

/** How many moves show before someone asks for the rest. */
const FIRST = 40;

const row = ({ id, work, city, country, wallet, dollars, from, sent, landed, share }: Row) => (
  <li key={id}>
    <p>
      {work}, {city}, {country} <a href={explorerAccount(wallet)} target="_blank" rel="noopener">{shortWallet(wallet)}</a>
    </p>
    <p>
      {showUsd(dollars)} from {CHAINS[from].name} over {CHAINS[from].by}
      {share && ` into ${share.name}`}
    </p>
    <span>
      <a href={sent} target="_blank" rel="noopener">Sent</a>
      {landed && <a href={landed} target="_blank" rel="noopener">Arrived</a>}
      {share && <a href={share.url} target="_blank" rel="noopener">Bought</a>}
    </span>
  </li>
);

/** Every move between chains, open to anyone, with links to look each one up. */
export default async function ProofPage() {
  const { rows, chains } = await readProof();
  const done = rows.filter((row) => !row.refused);
  const refused = rows.filter((row) => row.refused);
  const people = chains.reduce((sum, chain) => sum + chain.people, 0);
  const dollars = chains.reduce((sum, chain) => sum + chain.dollars, 0);
  // A route counts once real dollars have gone over it.
  const used = chains.filter(({ moves }) => moves > 0);
  const countries = new Set(rows.map(({ country }) => country)).size;
  const totals = [
    { label: "accounts", value: people.toLocaleString("en-US") },
    { label: "countries", value: String(countries) },
    { label: "routes to Stellar", value: String(used.length) },
    { label: "moved", value: showUsd(dollars) },
  ];

  return (
    <div className="proofs-page">
      <h1>Proof</h1>
      <p className="lead">The agents decide, the dollars move to Stellar, and each person’s rules hold.</p>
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
        {used.map(({ id, name, by, url, moves }) => (
          <a key={id} href={url} target="_blank" rel="noopener">
            {name} over {by}, {moves} {moves === 1 ? "move" : "moves"}
          </a>
        ))}
      </p>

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
                <a href={sent} target="_blank" rel="noopener">See the refusal</a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>Every move</h2>
        {done.length === 0 && <p>Nothing has moved yet.</p>}
        <ul>{done.slice(0, FIRST).map(row)}</ul>
        {done.length > FIRST && (
          <details>
            <summary>{(done.length - FIRST).toLocaleString("en-US")} more</summary>
            <ul>{done.slice(FIRST).map(row)}</ul>
          </details>
        )}
      </section>
    </div>
  );
}
