import "@fontsource-variable/gabarito";
import "@fontsource-variable/figtree";
import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Awning } from "@/components/Awning";

export const metadata: Metadata = {
  title: "Seabe",
  description: "When Mom shops, her family abroad buys her a small share of the company she bought from.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <p className="notice">
          This is a demo on Stellar’s test network. The dollars and shares are not real.
        </p>
        <header className="top">
          <Link href="/" className="brand">
            <Awning className="mark" /> Seabe
          </Link>
          <nav>
            <Link href="/">Family</Link>
            <Link href="/proof">Proof</Link>
            <Link href="/pulse">Pulse</Link>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
