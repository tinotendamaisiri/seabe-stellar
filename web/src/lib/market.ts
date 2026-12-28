import { dollarRates } from "./rates";

/**
 * What Yahoo Finance knows about a share. xStocks only has a price while the
 * stock market is open, and these agents meet at night and at weekends.
 */
const YAHOO = "https://query1.finance.yahoo.com";
const DAY_MS = 86_400_000;
/** Longer than any holiday closes a market. An older price means nobody trades the share. */
const MAX_AGE_MS = 7 * DAY_MS;

/** How Yahoo ends the names of shares on each exchange. */
const ENDINGS: Record<string, string> = {
  XLON: ".L",
  XETR: ".DE",
  XPAR: ".PA",
  XMAD: ".MC",
  XHEL: ".HE",
  MTAA: ".MI",
  XAMS: ".AS",
  XBRU: ".BR",
  XWBO: ".VI",
  XLIS: ".LS",
  XDUB: ".IR",
};

/** Yahoo's name for a share that xStocks lists as `symbol` on the exchange `mic`. */
export function yahooName(symbol: string, mic = ""): string {
  if (mic === "XHKG") return `${symbol.padStart(4, "0")}.HK`;
  if (mic === "XTKS") return `${symbol}.T`;
  if (mic === "XKRX") return `${symbol}.KS`;
  // In Europe xStocks adds one letter for the exchange: Heineken is HEIAA.
  if (mic in ENDINGS) return symbol.slice(0, -1) + ENDINGS[mic];
  return symbol.replace(".", "-");
}

type Chart = {
  meta: {
    symbol: string;
    currency: string;
    regularMarketPrice: number;
    regularMarketTime: number;
    longName?: string;
    shortName?: string;
  };
  timestamp?: number[];
  events?: { dividends?: Record<string, { amount: number; date: number }> };
  indicators: { quote: { close?: (number | null)[] }[] };
};

/** The last price someone paid on the exchange, with what the share did before. */
export type Past = {
  /** Dollars. */
  price: number;
  /** The day of that price, such as "2026-12-24". */
  day: string;
  /** Percent up or down in the past year, without dividends. */
  pastYear: number | null;
  /** The deepest fall from a high in the past five years, in percent. */
  worstFall: number | null;
  /** Dividends of the past year in percent of the price, or null if none are listed. */
  dividends: number | null;
};

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Two companies can share a ticker, so what they are called has to fit as well. */
function isSame(name: string, { symbol, longName = "", shortName = "" }: Chart["meta"]): boolean {
  const theirs = words(`${longName} ${shortName}`);
  return (
    name === symbol ||
    words(name).some((word) => theirs.includes(word)) ||
    // "SP500" is "SPDR S&P 500 ETF".
    theirs.join("").includes(words(name).join(""))
  );
}

/** Works out a share's past from its weekly prices, or null if they can't be trusted. */
export function readPast(
  { meta, timestamp = [], events, indicators }: Chart,
  name: string,
  rates: Record<string, number>,
  now: number,
): Past | null {
  if (!isSame(name, meta)) return null;
  // London counts in pence.
  const isPence = meta.currency === "GBp";
  const rate = meta.currency === "USD" ? 1 : rates[isPence ? "GBP" : meta.currency];
  const at = meta.regularMarketTime * 1000;
  if (!rate || !(meta.regularMarketPrice > 0) || now - at > MAX_AGE_MS) return null;

  const closes = (indicators.quote[0]?.close ?? []).flatMap((close, i) =>
    close ? [{ close, at: timestamp[i] * 1000 }] : [],
  );
  const last = meta.regularMarketPrice;
  const yearAgo = now - 365 * DAY_MS;
  const before = closes.findLast((c) => c.at <= yearAgo);
  let high = 0;
  let deepest = 0;
  for (const { close } of closes) {
    high = Math.max(high, close);
    deepest = Math.min(deepest, close / high - 1);
  }
  const paid = Object.values(events?.dividends ?? {})
    .filter(({ date }) => date * 1000 > yearAgo)
    .reduce((sum, { amount }) => sum + amount, 0);
  const percent = (part: number) => Math.round(part * 1000) / 10;
  return {
    price: last / (isPence ? 100 : 1) / rate,
    day: new Date(at).toISOString().slice(0, 10),
    pastYear: before ? percent(last / before.close - 1) : null,
    worstFall: closes.length > 0 ? percent(deepest) : null,
    dividends: paid > 0 ? percent(paid / last) : null,
  };
}

async function get<T>(path: string, revalidate: number): Promise<T> {
  const response = await fetch(YAHOO + path, {
    headers: { "user-agent": "Mozilla/5.0" },
    next: { revalidate },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Yahoo Finance answered ${response.status} to ${path}`);
  return (await response.json()) as T;
}

export async function pastOf(symbol: string, name: string): Promise<Past | null> {
  type Reply = { chart: { result: Chart[] | null } };
  const [{ chart }, rates] = await Promise.all([
    get<Reply>(
      `/v8/finance/chart/${encodeURIComponent(symbol)}?range=5y&interval=1wk&events=div`,
      1800,
    ),
    dollarRates(),
  ]);
  return chart.result ? readPast(chart.result[0], name, rates, Date.now()) : null;
}

/** What one coin costs in dollars, such as "ETH". */
export async function coinPrice(coin: string): Promise<number> {
  const { chart } = await get<{ chart: { result: Chart[] | null } }>(`/v8/finance/chart/${coin}-USD?range=1d&interval=1d`, 600);
  const price = chart.result?.[0].meta.regularMarketPrice;
  if (!price) throw new Error(`No price for ${coin}`);
  return price;
}

/** The shares that changed hands most on the last trading day, largest companies first. */
export async function busiest(): Promise<{ symbol: string; price: number }[]> {
  type Found = { symbol: string; regularMarketPrice?: number; marketCap?: number; currency?: string };
  type Reply = { finance: { result: { quotes: Found[] }[] | null } };
  const list = "/v1/finance/screener/predefined/saved?scrIds=most_actives&count=200";
  const { finance } = await get<Reply>(list, 1800);
  return (finance.result?.[0]?.quotes ?? [])
    .sort((a, b) => (b.marketCap ?? 0) - (a.marketCap ?? 0))
    .flatMap(({ symbol, regularMarketPrice: price, currency }) =>
      price && currency === "USD" ? [{ symbol, price }] : [],
    );
}

export type Headline = { title: string; publisher: string; day: string; url: string };

/** The newest headlines about a company or a subject. */
export async function headlines(about: string): Promise<Headline[]> {
  type Story = { title: string; publisher: string; link: string; providerPublishTime: number };
  const query = new URLSearchParams({ q: about, newsCount: "6", quotesCount: "0" });
  const { news = [] } = await get<{ news?: Story[] }>(`/v1/finance/search?${query}`, 1800);
  return news.map(({ title, publisher, link, providerPublishTime }) => ({
    title,
    publisher,
    day: new Date(providerPublishTime * 1000).toISOString().slice(0, 10),
    url: link,
  }));
}
