"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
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
  const pathname = usePathname();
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
      {/* On their own page, people have Settings and Sign out in that corner. */}
      {!pathname.startsWith("/w/") && (
        <Link className="pill how-link" href="/#how" onClick={close}>
          <span aria-hidden="true" /> How it works
        </Link>
      )}
      {isOpen && (
        <nav className="sheet" id="menu" aria-label="Menu">
          <LogIn onClick={close} />
          <Link href="/#how" onClick={close}>How it works</Link>
          {mine && <Link href="/proof" onClick={close}>What people invest in</Link>}
          <a href={explorerContract(deployment.seabe)}>The contract on Stellar</a>
          {/* Not a Link: on the login page itself only the part after the # changes. */}
          {mine && <a href="/login#new" onClick={close}>Log in on a new device</a>}
          {mine && <button onClick={leave}>Sign out</button>}
          <p>Seabe runs on Stellar’s test network. The dollars and shares aren’t real.</p>
        </nav>
      )}
    </header>
  );
}
