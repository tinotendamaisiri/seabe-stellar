"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { showLocal, showShares, showUsd } from "@/lib/money";
import type { WorkerView } from "@/lib/types";
import { QrCode } from "./QrCode";
import { WorkerPhone } from "./WorkerPhone";

type Props = {
  street: string;
  worker: WorkerView;
  rates: Record<string, number>;
  /** Whether this device holds the worker's key. */
  isMine: boolean;
  onChange: () => Promise<void>;
};

export function WorkerCard({ street, worker, rates, isMine, onChange }: Props) {
  const { address, name, work, place, currency, tips, tipCount, holdings } = worker;
  const [isOpen, setOpen] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(location.origin), []);
  const local = showLocal(tips, currency, rates);

  return (
    <li className={isOpen ? "worker open" : "worker"}>
      <div className="badge">
        {origin && <QrCode text={`${origin}/t/${address}`} label={`Code to tip ${name}`} />}
        <Link className="button" href={`/t/${address}`}>
          Tip {name.split(" ")[0]}
        </Link>
      </div>
      <div className="who">
        <h3>{name}</h3>
        <p>
          {work}
          {place.spot && `, ${place.spot}`}
        </p>
        <p className="tips">
          <strong>{showUsd(tips)}</strong>{" "}
          {tips > 0 ? `in new tips${local && `, ${local}`}` : "no new tips"}
          {tipCount > 1 && ` from ${tipCount} clients`}
        </p>
        {holdings.length > 0 && (
          <ul className="owns">
            {holdings.map(({ share, shares, worth }) => (
              <li key={share.id}>
                {showShares(shares)} {share.name}
                {worth !== null && `, ${showUsd(worth)}`}
              </li>
            ))}
          </ul>
        )}
        {isMine && (
          <button className="plain" onClick={() => setOpen(!isOpen)} aria-expanded={isOpen}>
            {isOpen ? "Close" : `${name.split(" ")[0]}’s phone`}
          </button>
        )}
      </div>
      {isOpen && <WorkerPhone page={`/s/${street}`} worker={worker} onChange={onChange} />}
    </li>
  );
}
