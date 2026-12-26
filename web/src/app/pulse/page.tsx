import type { Metadata } from "next";
import { COMPANIES, type Ticker } from "@/lib/companies";

export const metadata: Metadata = { title: "Pulse | Seabe" };

/** Made-up group totals, in dollars, for two weeks. */
const SAMPLE: { ticker: Ticker; last: number; now: number }[] = [
  { ticker: "SIM", last: 6120, now: 7350 },
  { ticker: "INN", last: 5480, now: 5210 },
  { ticker: "AXIA", last: 2300, now: 3180 },
  { ticker: "TSL", last: 940, now: 910 },
];

export default function Pulse() {
  const most = Math.max(...SAMPLE.flatMap((s) => [s.last, s.now]));
  return (
    <article className="page">
      <h1>Where families shopped this week</h1>
      <p className="lead">
        This is sample data. With real families, this page would show only group totals, never one
        person’s spending.
      </p>
      <ul className="pulse">
        {SAMPLE.map(({ ticker, last, now }) => {
          const change = Math.round((now / last - 1) * 100);
          return (
            <li key={ticker}>
              <h2>{COMPANIES[ticker].name}</h2>
              <p>
                {change > 0 ? `Up ${change}%` : `Down ${-change}%`} on last week
              </p>
              <div className="bar now" style={{ width: `${(now / most) * 100}%` }}>
                ${now.toLocaleString("en-US")}
              </div>
              <div className="bar" style={{ width: `${(last / most) * 100}%` }}>
                ${last.toLocaleString("en-US")}
              </div>
            </li>
          );
        })}
      </ul>
      <p>
        The darker bar is this week, and the lighter bar is last week. This shows where people shop.
        It doesn’t say what a share price will do, and it isn’t advice to buy anything.
      </p>
    </article>
  );
}
