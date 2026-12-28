import { unstable_cache } from "next/cache";
import { busiest, pastOf, type Past, yahooName } from "./market";
import type { Quote, Share } from "./types";

/**
 * What the broker can sell: whatever exists as a real tokenized share. xStocks
 * publishes that list, with prices, at https://docs.xstocks.fi
 */
const XSTOCKS = "https://api.xstocks.fi/api/v2/public/assets";
const DAY = 86_400;

type Asset = {
  symbol: string;
  name: string;
  isTradingHalted: boolean;
  underlying: { symbol: string; exchange: { name: string; mic: string } | null } | null;
};
type Listed = Share & { symbol: string; yahoo: string };

async function get<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return (await response.json()) as T;
}

/**
 * Funds that multiply or bet against another price every day. They lose value
 * over time by design, so no agent should put someone's tips in one.
 */
const GAMBLES = /\b[23](\.\d+)?x\b|\bdaily\b|\bultrapro\b|\bvix\b/i;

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
    isTradingHalted || !underlying || GAMBLES.test(name)
      ? []
      : [
          {
            // The contract names a share with letters, digits and underscores.
            id: symbol.replace(/x$/, "").replace(/[^A-Za-z0-9]/g, "_").toUpperCase(),
            name: name.replace(/ xStock$/, ""),
            exchange: underlying.exchange?.name ?? "",
            symbol,
            yahoo: yahooName(underlying.symbol, underlying.exchange?.mic),
          },
        ],
  );
}

/**
 * The download is about 10 MB and what we need of it is small, so the result is
 * kept for a day and shared by all servers.
 */
const world = unstable_cache(download, ["shares-2"], { revalidate: DAY });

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

/** The shares behind these names, without the names that the broker doesn't know. */
export async function sharesNamed(names: string[]): Promise<Share[]> {
  const found = await Promise.all(names.map((name) => shareNamed(name).catch(() => null)));
  return found.filter((share) => share !== null);
}

/** What xStocks asks for a share right now, or null while its market is closed. */
async function quoteOf({ symbol }: Listed): Promise<number | null> {
  const url = `${XSTOCKS}/${encodeURIComponent(symbol)}/price-data`;
  const { quote } = await get<{ quote: number | null }>(url, { next: { revalidate: 60 } });
  return quote && quote > 0 ? quote : null;
}

/** Dollars, and the day they are from if the market is closed and this is the last price paid there. */
export type Price = { price: number; closedSince?: string };

/** The price now or else the last one, or null if neither is known. */
export async function latestPrice(id: string): Promise<Price | null> {
  const found = (await world()).find((s) => s.id === id);
  if (!found) throw new Error(`${id} is not on the list`);
  const quote = await quoteOf(found).catch(() => null);
  if (quote) return { price: quote };
  const past = await pastOf(found.yahoo, found.name);
  return past && { price: past.price, closedSince: past.day };
}

/** What people trade most today and the broker sells too, for everyone to see while the agents think. */
export async function tradedToday(): Promise<Quote[]> {
  const [list, traded] = await Promise.all([world(), busiest()]);
  return traded
    .flatMap(({ symbol, price }) => {
      const found = list.find(({ yahoo }) => yahoo === symbol);
      return found ? [{ id: found.id, name: found.name, price }] : [];
    })
    .slice(0, 40);
}

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Names for someone who is still typing: those that begin that way come first. */
export async function suggestShares(typed: string): Promise<Share[]> {
  const wanted = words(typed).join(" ");
  if (!wanted) return [];
  const rank = ({ id, name }: Listed) => {
    const plain = words(name).join(" ");
    if (id.toLowerCase() === wanted || plain === wanted) return 0;
    if (plain.startsWith(wanted)) return 1;
    return ` ${plain}`.includes(` ${wanted}`) ? 2 : 3;
  };
  return (await world())
    .map((listed) => ({ listed, rank: rank(listed) }))
    .filter((found) => found.rank < 3)
    // Among equals, the shorter name is the company and not a fund around it.
    .sort((a, b) => a.rank - b.rank || a.listed.name.length - b.listed.name.length)
    .slice(0, 6)
    .map(({ listed }) => share(listed));
}

export type Offer = Share & { price: number } & Partial<Omit<Past, "price">>;

/** Shares whose name or ticker fits best and that can be bought now, with their price and past. */
export async function searchShares(query: string): Promise<Offer[]> {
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
      const [quote, past] = await Promise.all([
        quoteOf(listed).catch(() => null),
        pastOf(listed.yahoo, listed.name).catch(() => null),
      ]);
      const price = quote ?? past?.price;
      if (!price) return [];
      return [{ ...share(listed), ...past, price: Number(price.toFixed(2)), day: quote ? undefined : past?.day }];
    }),
  );
  return priced.flat();
}
