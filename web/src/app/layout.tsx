import "@fontsource-variable/inter";
import "@fontsource-variable/outfit";
import "./globals.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Nav } from "@/components/Nav";
import { Ring } from "@/components/Ring";
import deployment from "@/deployment.json";
import { explorerContract } from "@/lib/explorer";

export const metadata: Metadata = {
  title: "Seabe",
  description:
    "Small tips. Shared investments. All over the world. Your Seabe agent joins your tips with others and invests them.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Ring />
        <Nav />
        <main>{children}</main>
        <footer>
          <p>
            Test network. The dollars and shares aren’t real.{" "}
            <a href={explorerContract(deployment.seabe)}>See the contract</a>
          </p>
          <p>
            Share prices from <a href="https://xstocks.fi">xStocks</a> and{" "}
            <a href="https://finance.yahoo.com">Yahoo Finance</a>. Exchange rates by{" "}
            <a href="https://www.exchangerate-api.com">Exchange Rate API</a>. Places by{" "}
            <a href="https://open-meteo.com">Open-Meteo</a> and <a href="https://www.geonames.org">GeoNames</a>.
          </p>
        </footer>
      </body>
    </html>
  );
}
