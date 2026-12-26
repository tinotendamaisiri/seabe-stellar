import type { Metadata } from "next";
import { explorerContract, fromShares, fromUsd, type Listing, read } from "@/lib/chain";
import { COMPANIES, TICKERS } from "@/lib/companies";
import { money, shares } from "@/lib/format";

export const metadata: Metadata = { title: "Proof | Seabe" };
export const dynamic = "force-dynamic";

export default async function Proof() {
  const [families, rows] = await Promise.all([
    read<number>("plan_count"),
    Promise.all(
      TICKERS.map(async (ticker) => {
        const l = await read<Listing>("get_listing", { ticker });
        return {
          ticker,
          price: fromUsd(l.price),
          promised: fromShares(l.issued),
          held: fromShares(l.held),
          at: new Date(Number(l.updated_at) * 1000),
        };
      }),
    ),
  ]);
  const backed = rows.every((r) => r.promised <= r.held);
  const updated = new Date(Math.min(...rows.map((r) => r.at.getTime())));

  return (
    <article className="page">
      <h1>{backed ? "Every share we promised is held" : "Some promised shares are missing"}</h1>
      <p className="lead">
        Seabe can’t promise a family more shares than the broker says it holds. The contract checks
        this on every purchase and refuses if the numbers don’t add up. These figures come straight
        from the contract.
      </p>
      <table>
        <thead>
          <tr>
            <th>Company</th>
            <th>Promised</th>
            <th>Held</th>
            <th>Price</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.ticker}>
              <td>{COMPANIES[r.ticker].name}</td>
              <td>{shares(r.promised)}</td>
              <td>{shares(r.held)}</td>
              <td>${r.price.toFixed(4)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {families} demo {families === 1 ? "family" : "families"} so far.{" "}
        <a href={explorerContract} target="_blank" rel="noreferrer">
          Check the contract yourself on Stellar
        </a>
        .
      </p>
      <h2>What this does and doesn’t prove</h2>
      <p>
        In this demo we play the broker, and its shares are test shares. The broker’s last report was{" "}
        {updated.toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })}, using closing
        prices from December 24, 2026. The contract proves that nobody is promised more than the
        broker reports. It can’t prove that the broker’s report is true. A real launch needs a
        licensed broker and an outside check of its records.
      </p>
      <p>
        Payment messages never go on Stellar. The contract stores only a scrambled fingerprint of
        each payment, so the same payment can’t be counted twice.
      </p>
    </article>
  );
}
