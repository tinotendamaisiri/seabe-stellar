import "@fontsource-variable/figtree";
import "@fontsource-variable/gabarito";
import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import deployment from "@/deployment.json";
import { explorerContract } from "@/lib/explorer";

export const metadata: Metadata = {
  title: "Seabe",
  description:
    "Tips go straight to the worker. At the end of the day the workers’ agents meet, agree on a share and buy it together.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" aria-label="Seabe, home">
            {/* A plain image: the logo is one small drawing that never changes size. */}
            <img src="/seabe.svg" alt="Seabe" width={110} height={48} />
          </Link>
          <p>Test network. The dollars and shares aren’t real.</p>
        </header>
        <main>{children}</main>
        <footer>
          <p>
            <a href={explorerContract(deployment.seabe)}>The contract on Stellar</a>
          </p>
          <p>
            Share prices from <a href="https://xstocks.fi">xStocks</a>. Exchange rates by{" "}
            <a href="https://www.exchangerate-api.com">Exchange Rate API</a>.
          </p>
        </footer>
      </body>
    </html>
  );
}
