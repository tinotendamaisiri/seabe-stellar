"use client";

import Link from "next/link";
import { useState } from "react";
import deployment from "@/deployment.json";
import { explorerContract } from "@/lib/explorer";

/** The bar that floats over every page. */
export function Nav() {
  const [isOpen, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <header className="nav" onKeyDown={(e) => e.key === "Escape" && close()}>
      <Link href="/" aria-label="Seabe, home" onClick={close}>
        {/* A plain image: the logo is one small drawing that never changes size. */}
        <img src="/seabe.svg" alt="Seabe" width={96} height={42} />
      </Link>
      <button className="menu" aria-expanded={isOpen} aria-controls="menu" onClick={() => setOpen(!isOpen)}>
        <span aria-hidden="true">+</span> Menu
      </button>
      <nav className="pill" aria-label="Main">
        <Link href="/#how">How it works</Link>
        <Link href="/#try">Try it</Link>
      </nav>
      <a className="pill proof-link" href={explorerContract(deployment.seabe)}>
        <span aria-hidden="true" /> Test network
      </a>
      {isOpen && (
        <nav className="sheet" id="menu" aria-label="Menu">
          <Link href="/#how" onClick={close}>How it works</Link>
          <Link href="/#try" onClick={close}>Create your tipping account</Link>
          <Link href="/sample" onClick={close}>See a sample street</Link>
          <a href={explorerContract(deployment.seabe)}>The contract on Stellar</a>
          <p>Seabe runs on Stellar’s test network. The dollars and shares aren’t real.</p>
        </nav>
      )}
    </header>
  );
}
