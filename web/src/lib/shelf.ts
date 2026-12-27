import { unstable_cache } from "next/cache";
import type { Share } from "./types";

/**
 * What the broker can sell: whatever exists as a real tokenized share. xStocks
 * publishes that list, with live prices, at https://docs.xstocks.fi
 */
const XSTOCKS = "https://api.xstocks.fi/api/v2/public/assets";
const DAY = 86_400;

type Asset = {
  symbol: string;
  name: string;
  isTradingHalted: boolean;
  underlying: { exchange: { name: string } | null } | null;
};
type Listed = Share & { symbol: string };

async function get<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return (await response.json()) as T;
}

/** The list comes in many large pages, so several are read at the same time. */
const PAGES_AT_ONCE = 6;

async function download(): Promise<Listed[]> {
  type Page = { nodes: Asset[]; page: { hasNextPage: boolean } };
  const assets: Asset[] = [];
  for (let first = 0; ; first += PAGES_AT_ONCE) {
    const pages = await Promise.all(
      Array.from({ length: PAGES_AT_ONCE }, (_, i) =>
        get<Page>(`${XSTOCKS}?page=${first + i}`, { cache: "no-store" }),
      ),
    );
    assets.push(...pages.flatMap(({ nodes }) => nodes));
    if (pages.some(({ page }) => !page.hasNextPage)) break;
  }
  return assets.flatMap(({ symbol, name, isTradingHalted, underlying }) =>
    isTradingHalted || !underlying?.exchange
      ? []
      : [
          {
            // The contract names a share with letters, digits and underscores.
            id: symbol.replace(/x$/, "").replace(/[^A-Za-z0-9]/g, "_").toUpperCase(),
            name: name.replace(/ xStock$/, ""),
            exchange: underlying.exchange.name,
            symbol,
          },
        ],
  );
}

/**
 * The download is about 10 MB and what we need of it is small, so the result is
 * kept for a day and shared by all servers.
 */
const world = unstable_cache(download, ["shares"], { revalidate: DAY });

const share = ({ id, name, exchange }: Listed): Share => ({ id, name, exchange });

export async function shareById(id: string): Promise<Share | null> {
  const found = (await world()).find((s) => s.id === id);
  return found ? share(found) : null;
}

/** The share meant by "KO", "KO (Coca-Cola)", "[KO]" or "Coca-Cola", and never a guess. */
export async function shareNamed(text: string): Promise<Share | null> {
  const list = await world();
  const wanted = text.trim();
  const [first = ""] = wanted.split(/[\s,:]+/);
  const inBrackets = wanted.match(/[[(]([^\])]+)[\])]/)?.[1] ?? "";
  const byId = [wanted, inBrackets, first.replace(/[[\]()]/g, "")]
    .map((id) => list.find((s) => s.id === id.toUpperCase()))
    .find(Boolean);
  const found = byId ?? list.find((s) => s.name.toLowerCase() === wanted.toLowerCase());
  return found ? share(found) : null;
}

/** The latest price in dollars, or null while the broker has none. */
export async function latestPrice(id: string): Promise<number | null> {
  const found = (await world()).find((s) => s.id === id);
  if (!found) throw new Error(`${id} is not on the list`);
  const url = `${XSTOCKS}/${encodeURIComponent(found.symbol)}/price-data`;
  const { quote } = await get<{ quote: number | null }>(url, { next: { revalidate: 60 } });
  return quote && quote > 0 ? quote : null;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Shares whose name or ticker fits best and that can be bought now, with their price. */
export async function searchShares(query: string): Promise<(Share & { price: number })[]> {
  const wanted = words(query).filter((word) => word.length > 1);
  const ticker = query.trim().toUpperCase();
  if (!ticker) return [];
  const scored = (await world()).map((listed) => {
    const name = words(listed.name);
    const hits = wanted.filter((w) => name.includes(w)).length;
    const starts = wanted.filter((w) => w.length > 3 && name.some((n) => n.startsWith(w))).length;
    const exact = listed.id === ticker ? wanted.length + 1 : 0;
    // Among equals, the shorter name is the company and not a fund around it.
    return { listed, score: hits + starts / 2 + exact - name.length / 100 };
  });
  const best = scored
    .filter(({ score }) => score > 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  const priced = await Promise.all(
    best.map(async ({ listed }) => {
      const price = await latestPrice(listed.id).catch(() => null);
      return price === null ? [] : [{ ...share(listed), price }];
    }),
  );
  return priced.flat();
}
