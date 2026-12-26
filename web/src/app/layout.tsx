import "@fontsource-variable/gabarito";
import "@fontsource-variable/figtree";
import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Awning } from "@/components/Awning";

export const metadata: Metadata = {
  title: "Seabe",
  description: "One pot for a family in different countries. When someone pays a shop, they get a small share of the company behind it.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <p className="notice">
          This is a demo on test networks. The dollars and shares are not real.
        </p>
        <header className="top">
          <Link href="/" className="brand">
            <Awning className="mark" /> Seabe
          </Link>
          <nav>
            <Link href="/">Family</Link>
            <Link href="/proof">Proof</Link>
          </nav>
        </header>
        <main>{children}</main>
        <footer>
          Share list and prices from <a href="https://xstocks.fi">xStocks</a>.{" "}
          <a href="https://www.exchangerate-api.com">Rates By Exchange Rate API</a>.
        </footer>
      </body>
    </html>
  );
}
