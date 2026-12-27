"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import deployment from "@/deployment.json";
import { logOut } from "@/lib/device";
import { explorerContract } from "@/lib/explorer";
import { LogIn } from "./LogIn";
import { useMine } from "./useMine";

/** The bar that floats over every page. */
export function Nav() {
  const [isOpen, setOpen] = useState(false);
  const router = useRouter();
  const mine = useMine();
  const close = () => setOpen(false);

  function leave() {
    close();
    logOut();
    router.push("/");
  }

  return (
    <header className="nav" onKeyDown={(e) => e.key === "Escape" && close()}>
      <Link href={mine ? `/w/${mine}` : "/"} aria-label="Seabe, home" onClick={close}>
        {/* A plain image: the logo is one small drawing that never changes size. */}
        <img src="/seabe.svg" alt="Seabe" width={96} height={42} />
      </Link>
      <button className="menu" aria-expanded={isOpen} aria-controls="menu" onClick={() => setOpen(!isOpen)}>
        <span aria-hidden="true">+</span> Menu
      </button>
      <nav className="pill" aria-label="Main">
        <LogIn />
        <Link href="/#how">How it works</Link>
      </nav>
      <a className="pill proof-link" href={explorerContract(deployment.seabe)}>
        <span aria-hidden="true" /> Test network
      </a>
      {isOpen && (
        <nav className="sheet" id="menu" aria-label="Menu">
          <LogIn onClick={close} />
          <Link href="/#how" onClick={close}>How it works</Link>
          <a href={explorerContract(deployment.seabe)}>The contract on Stellar</a>
          {mine && <button onClick={leave}>Log out</button>}
          <p>Seabe runs on Stellar’s test network. The dollars and shares aren’t real.</p>
        </nav>
      )}
    </header>
  );
}
