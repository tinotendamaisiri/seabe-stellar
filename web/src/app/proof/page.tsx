import type { Metadata } from "next";
import { explorerContract, fromShares, fromUsd, type Listing, read } from "@/lib/chain";
import { deskCompanies, deskListing, fromArc } from "@/lib/bridge";
import { shares } from "@/lib/format";
import { HARARE_PRICES, shareById } from "@/lib/shelf";

export const metadata: Metadata = { title: "Proof | Seabe" };
export const dynamic = "force-dynamic";

type Row = { id: string; name: string; chain: string; price: number; promised: number; held: number };

const onStellar = () =>
  Promise.all(
    Object.entries(HARARE_PRICES).map(async ([ticker, { name }]): Promise<Row> => {
      const l = await read<Listing>("get_listing", { ticker });
      const [promised, held] = [fromShares(l.issued), fromShares(l.held)];
      return { id: ticker, name, chain: "Stellar", price: fromUsd(l.price), promised, held };
    }),
  );

const onArc = async () =>
  Promise.all(
    (await deskCompanies()).map(async (id): Promise<Row> => {
      const [l, share] = await Promise.all([deskListing(id), shareById(id)]);
      const [promised, held] = [fromShares(l.issued), fromShares(l.held)];
      return { id, name: share?.name ?? id, chain: "Arc", price: fromArc(l.price), promised, held };
    }),
  );

export default async function Proof() {
  const [families, stellar, arc] = await Promise.all([
    read<number>("plan_count"),
    onStellar(),
    onArc().catch(() => null),
  ]);
  const rows = [...stellar, ...(arc ?? [])];
  const backed = rows.every((r) => r.promised <= r.held);

  return (
    <article className="page">
      <h1>{backed ? "Every share we promised is held" : "Some promised shares are missing"}</h1>
      <p className="lead">
        Seabe can’t promise a family more shares than the broker says it holds. Each contract checks
        this on every purchase and refuses if the numbers don’t add up. These figures come straight
        from the contracts.
      </p>
      <table>
        <thead>
          <tr>
            <th>Company</th>
            <th>Blockchain</th>
            <th>Promised</th>
            <th>Held</th>
            <th>Price</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td>
              <td>{r.chain}</td>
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
      {!arc && <p className="error">We can’t reach Arc right now, so its companies are missing here.</p>}
      <h2>What this does and doesn’t prove</h2>
      <p>
        In this demo we play both brokers, and the shares are test shares. Harare prices are closing
        prices from December 24, 2026. For the rest of the world, a company appears here once a
        family buys it, at the live price of its real tokenized share. The contracts prove that
        nobody is promised more than the brokers report. They can’t prove that the reports are true.
        A real launch needs licensed brokers and an outside check of their records.
      </p>
      <p>
        Payment messages never go on Stellar. The contract stores only a scrambled fingerprint of
        each payment, so the same payment can’t be counted twice.
      </p>
    </article>
  );
}
