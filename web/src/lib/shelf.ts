/**
 * What the brokers can sell. Nothing here depends on the shop: the agent finds
 * the company first, and only then looks for it on a shelf.
 */

/** The two brokers. Each works on one blockchain and gets a part of the cap. */
export const MARKETS = {
  HARARE: { name: "Harare", chain: "Stellar" },
  WORLD: { name: "The rest of the world", chain: "Arc" },
} as const;
export type Market = keyof typeof MARKETS;
export const MARKET_IDS = Object.keys(MARKETS) as Market[];

export type Share = {
  /** How the contracts name it: letters, digits and underscores. */
  id: string;
  name: string;
  exchange: string;
  market: Market;
};

/** How the agent describes a company it found. */
export type Company = { name: string; isins: string[] };

/**
 * The Harare broker's six companies, all on the Victoria Falls Stock Exchange,
 * with their closes of 24 Dec 2026 in US dollars from
 * https://africanfinancials.com/victoria-falls-stock-exchange-share-prices/
 */
export const HARARE_PRICES: Record<string, { name: string; price: number }> = {
  SIM: { name: "Simbisa Brands", price: 0.5525 },
  INN: { name: "Innscor Africa", price: 1.4195 },
  AXIA: { name: "Axia Corporation", price: 0.1735 },
  FCA: { name: "First Capital Bank", price: 0.158 },
  SCIL: { name: "Seed Co International", price: 0.3848 },
  TSL: { name: "TSL", price: 0.2056 },
};
const HARARE: Share[] = Object.entries(HARARE_PRICES).map(([id, { name }]) => ({
  id,
  name,
  exchange: "Victoria Falls Stock Exchange",
  market: "HARARE",
}));

/**
 * The world broker sells whatever exists as a real tokenized share. xStocks
 * publishes that list, with prices, at https://docs.xstocks.fi
 */
const XSTOCKS = "https://api.xstocks.fi/api/v2/public/assets";

type Asset = {
  symbol: string;
  name: string;
  underlyingIsin: string | null;
  isTradingHalted: boolean;
  underlying: { exchange: { name: string } | null } | null;
};
type Trading = { openNow: boolean; nextChangeAt: string | null };
type Listed = Share & { symbol: string; isin: string | null };

async function get<T>(url: string, seconds: number): Promise<T> {
  const response = await fetch(url, { next: { revalidate: seconds } });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return (await response.json()) as T;
}

let loaded: { at: number; shares: Promise<Listed[]> } | undefined;

async function load(): Promise<Listed[]> {
  const assets: Asset[] = [];
  for (let page = 0, more = true; more; page++) {
    const { nodes, page: at } = await get<{ nodes: Asset[]; page: { hasNextPage: boolean } }>(
      `${XSTOCKS}?page=${page}`,
      86_400,
    );
    assets.push(...nodes);
    more = at.hasNextPage;
  }
  return assets
    .filter((a) => !a.isTradingHalted && a.underlying?.exchange)
    .map((a) => ({
      id: a.symbol.replace(/x$/, "").replace(/[^A-Za-z0-9]/g, "_").toUpperCase(),
      name: a.name.replace(/ xStock$/, ""),
      exchange: a.underlying!.exchange!.name,
      market: "WORLD",
      symbol: a.symbol,
      isin: a.underlyingIsin,
    }));
}

/** The whole list, kept for a day. A failed download is tried again. */
function world(): Promise<Listed[]> {
  if (!loaded || Date.now() - loaded.at > 86_400_000) {
    const shares = load();
    loaded = { at: Date.now(), shares };
    shares.catch(() => (loaded = undefined));
  }
  return loaded.shares;
}

export const worldSize = async () => (await world()).length;

const LEGAL =
  /\b(the|and|plc|inc|incorporated|corp|corporation|co|company|companies|ltd|limited|group|holding|holdings|sa|se|ag|nv|ab|spa|asa|oyj|class [a-c]|adr)\b/g;
const plain = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(LEGAL, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The share of a company, from whichever broker has it. */
export async function findShare({ name, isins }: Company): Promise<Share | null> {
  const wanted = plain(name);
  if (!wanted) return null;
  const local = HARARE.find((s) => plain(s.name) === wanted);
  if (local) return local;
  const shares = await world();
  // An ISIN names one share exactly. Names only count if a single one matches.
  const byIsin = shares.find((s) => s.isin && isins.includes(s.isin));
  const byName = shares.filter((s) => plain(s.name) === wanted);
  const found = byIsin ?? (byName.length === 1 ? byName[0] : undefined);
  if (!found) return null;
  const { id, name: full, exchange, market } = found;
  return { id, name: full, exchange, market };
}

export async function shareById(id: string): Promise<Share | null> {
  return HARARE.find((s) => s.id === id) ?? (await world()).find((s) => s.id === id) ?? null;
}

export type Quote =
  | { price: number }
  /** `opensAt` is null when the market is open but has no price yet. */
  | { price: null; opensAt: string | null };

/** The latest price in dollars or, while there is none, when the market opens. */
export async function worldQuote(id: string): Promise<Quote> {
  const share = (await world()).find((s) => s.id === id);
  if (!share) throw new Error(`${id} is not on the list`);
  const url = `${XSTOCKS}/${encodeURIComponent(share.symbol)}`;
  const { quote } = await get<{ quote: number | null }>(`${url}/price-data`, 60);
  if (quote && quote > 0) return { price: quote };
  const { trading } = await get<{ trading: Trading | null }>(url, 60);
  return { price: null, opensAt: trading && !trading.openNow ? trading.nextChangeAt : null };
}
