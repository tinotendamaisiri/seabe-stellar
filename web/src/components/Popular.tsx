"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { call } from "@/lib/device";
import { countOf, showUsd } from "@/lib/money";
import type { Popularity } from "@/lib/types";

/** What other people have been investing in, so that a new account has something to look at too. */
export function Popular({ address }: { address: string }) {
  const [shares, setShares] = useState<Popularity[]>();
  useEffect(() => {
    call<{ shares: Popularity[] }>(`accounts/${address}/everyone?brief`, "GET", undefined, address)
      .then(({ shares }) => setShares(shares))
      .catch(console.error);
  }, [address]);
  if (!shares || shares.length === 0) return null;

  return (
    <section className="panel popular">
      <h2>What people invest in</h2>
      <ul>
        {shares.map(({ name, people, dollars }) => (
          <li key={name}>
            <h4>{name}</h4>
            <p>{showUsd(dollars)}</p>
            <small>{countOf(people, "person", "people")}</small>
          </li>
        ))}
      </ul>
      <Link className="button plain" href="/proof">
        See all, with proof
      </Link>
    </section>
  );
}
