import "@fontsource-variable/gabarito";
import "@fontsource-variable/figtree";
import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Awning } from "@/components/Awning";

export const metadata: Metadata = {
  title: "Seabe",
  description: "Turns the time you spend in apps and the AI tokens you use into shares in the companies behind them, from one family pot.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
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
          Share list and prices from <a href="https://xstocks.fi">xStocks</a>.
        </footer>
      </body>
    </html>
  );
}
