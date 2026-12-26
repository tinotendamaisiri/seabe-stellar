import type { Metadata } from "next";
import { explorerContract, fromShares, read } from "@/lib/chain";
import { deskCompanies, deskListing, fromArc } from "@/lib/bridge";
import { shares } from "@/lib/format";
import { shareById } from "@/lib/shelf";

export const metadata: Metadata = { title: "Proof | Seabe" };
export const dynamic = "force-dynamic";

type Row = { id: string; name: string; price: number; promised: number; held: number };

const onArc = async () =>
  Promise.all(
    (await deskCompanies()).map(async (id): Promise<Row> => {
      const [l, share] = await Promise.all([deskListing(id), shareById(id)]);
      const [promised, held] = [fromShares(l.issued), fromShares(l.held)];
      return { id, name: share?.name ?? id, price: fromArc(l.price), promised, held };
    }),
  );

export default async function Proof() {
  const [families, arc] = await Promise.all([
    read<number>("plan_count"),
    onArc().catch(() => null),
  ]);
  const rows = arc ?? [];
  const backed = rows.every((r) => r.promised <= r.held);

  return (
    <article className="page">
      <h1>{backed ? "Every share we promised is held" : "Some promised shares are missing"}</h1>
      <p className="lead">
        Seabe can’t promise a family more shares than the broker says it holds. The broker’s
        contract on Arc checks this on every order and sends the dollars back if the numbers don’t
        add up. These figures come straight from it.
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
            <tr key={r.id}>
              <td>{r.name}</td>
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
      {!arc && <p className="error">We can’t reach Arc right now, so the list is missing.</p>}
      <h2>What this does and doesn’t prove</h2>
      <p>
        In this demo we play the broker, and the shares are test shares. A company appears here once
        a family buys it, at the live price of its real tokenized share. The contract proves that
        nobody is promised more than the broker reports. It can’t prove that the reports are true. A
        real launch needs a licensed broker and an outside check of its records.
      </p>
      <p>
        The names of your apps never go on Stellar. The contract stores a scrambled fingerprint of
        each app and day with a number, so that no minute and no token is paid for twice.
      </p>
    </article>
  );
}
