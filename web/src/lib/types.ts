import type { ChainId, WayId } from "./chains";
import type { Model } from "./models";
import type { Check } from "./rules";
import type { Abroad } from "./terms";

/** What the browser and the server tell each other. Nothing here is secret-aware code. */

/** Whom a worker's agent may sit down with. Each one includes those before it. */
export const REACHES = ["counter", "block", "city", "world"] as const;
export type Reach = (typeof REACHES)[number];

/** Where someone works, from near to far. Any part but the city can be empty. */
export type Place = { spot: string; block: string; city: string; country: string };

/** What a worker tells Seabe about themselves. Dollars, as numbers. */
export type Person = {
  name: string;
  work: string;
  /** In their own words, such as "petrol station on 2nd Street, Harare". */
  where: string;
  /** What they want from their money. Only their own agent reads it. */
  goals: string;
  reach: Reach;
  dailyMax: number;
  keep: number;
};

/** What a worker allows their agent to do with their tips. Only they can set or change it. */
export type Rules = {
  /** All new tips, half of them, or only what goes beyond the amount in `above`. */
  invest: "all" | "half" | "above";
  /** Dollars that always stay in the account. Counts only with "above". */
  above: number;
  /** Most dollars in a day. */
  dailyMax: number;
  buy: "named" | "known" | "funds" | "agent";
  /** The companies they named, with commas between them. */
  companies: string;
  /** Kinds of business they never want to own, and companies by name. */
  never: string[];
  neverCompanies: string;
};

/** One of someone's jobs, and when they clock out of it, such as "17:30". */
export type Shift = { work: string; where: string; clockOut: string };

export type Share = { id: string; name: string; exchange: string };

export type Holding = {
  share: Share;
  shares: number;
  paid: number;
  worth: number | null;
  /** Bought with dollars from another chain, which a contract of its own holds. */
  isAbroad?: true;
};

/** What anyone with the street's link can see about a worker. */
export type WorkerView = {
  address: string;
  name: string;
  work: string;
  place: Place;
  reach: Reach;
  /** The money they use every day, such as "KES". */
  currency: string;
  /** Tips that no meeting has put to work yet. */
  tips: number;
  tipCount: number;
  holdings: Holding[];
};

/** What only the worker's own phone can see. */
export type PrivateView = {
  goals: string;
  dailyMax: number;
  keep: number;
  balance: number;
  messages: Message[];
  /** The AI their agent thinks with, and the ones they can pick. */
  model: string;
  models: Model[];
};

/** From an agent to its own person, after a meeting. */
export type Message = {
  meeting: string;
  at: string;
  /** What happened to their money, written by the code and not by the AI. Older letters have none. */
  result?: string;
  text: string;
};

export type Source = { url: string; title: string };

/** One thing said at a meeting. */
export type Line = {
  who: string;
  name: string;
  text: string;
  /** The share the agent speaks for now, and how many dollars it might put in. */
  backs: Share | null;
  upTo: number;
  /** What the person is after, to finish "They want …". Older meetings have none. */
  wants?: string;
  sources: Source[];
};

/** How one agent decided, once the talking was over. */
export type Decision = {
  who: string;
  name: string;
  /** The share it wants most. Older meetings have none. */
  vote?: string;
  /** How many people it speaks for. */
  heads?: number;
  /** What goes into each share it can live with, if that one wins. */
  amounts: Record<string, number>;
  why: string;
  /** The AI that ran this agent. */
  ai?: string;
};

export type Bought = {
  share: Share;
  price: number;
  /** The day of that price, if the stock market was closed. */
  closedSince?: string;
  total: number;
  url: string;
  /** The purchase with dollars from other chains, which has a contract of its own. */
  abroadUrl?: string;
  parts: { who: string; name: string; amount: number; shares: number }[];
  /** What Stellar charged for the purchase, in dollars. Seabe paid it. */
  fee?: number;
};

/** What one journey cost, in dollars. Network costs are those of the test networks, at the price of the coin that day. */
export type Fees = {
  /** Taken out of the worker's own dollars on the way. */
  taken: number;
  /** What Seabe paid: to send them, for the message, and to receive them on Stellar. */
  sending: number;
  message: number;
  receiving: number;
};

/** Someone's dollars on their way from another chain to their own account on Stellar. */
export type Trip = {
  who: string;
  name: string;
  from: ChainId;
  way: WayId;
  /** Why the agent picked this way. The first test accounts had theirs set by us, so they have none. */
  why?: string;
  dollars: number;
  /** Where anyone can see the dollars leave, or being held back. */
  sent: string;
  /** Where anyone can see them arrive on Stellar. */
  landed?: string;
  /** The contract held them back: the agent asked for more than its person's rules leave. */
  refused?: { asked: number; left: number };
  fees?: Fees;
  /** Not there in time for the purchase. The dollars wait for the next meeting. */
  isLate?: true;
};

export type Seat = {
  who: string;
  name: string;
  work: string;
  place: Place;
  canSpend: number;
  /** A made-up worker, who fills a seat while nobody else is there. */
  isSample?: boolean;
};

/** Everything about one meeting. Its fingerprint goes on Stellar with the purchase. */
export type Minutes = {
  id: string;
  at: string;
  seats: Seat[];
  lines: Line[];
  decisions: Decision[];
  /** The least each person has to put in, if tonight's investment asks for one. */
  leastEach?: number;
  /** The share most people wanted, or why there is none. */
  outcome: { share: Share; price: number } | { nothing: string };
};

export type MeetingView = {
  id: string;
  /** The exact text that was fingerprinted. */
  minutes: string;
  bought: Bought | null;
  /** The dollars that came from other chains for it, or were held back. */
  trips?: Trip[];
};

export type Step =
  | { type: "seated"; meeting: string; seats: Seat[]; minimum: number; market: Quote[] }
  /** Tipped, but not at a table tonight. */
  | { type: "absent"; people: { name: string; why: "limits" | "alone" | "rules" }[] }
  | { type: "speaking"; who: string }
  /** With the price of the share it backs, if there is one. */
  | { type: "said"; line: Line; price?: number }
  /** The AI failed this agent, so its turn passes. */
  | { type: "silent"; who: string }
  | { type: "deciding" }
  | { type: "decided"; decisions: Decision[] }
  /** The share with the most people behind it is being bought. */
  | { type: "buying"; verdict: Verdict }
  /** Dollars left another chain, arrived on Stellar, or were held back. */
  | { type: "moved"; trip: Trip }
  /** The agents are done. The money moves once the page hands this ticket back. */
  | { type: "paused"; ticket: string }
  | { type: "bought"; bought: Bought }
  | { type: "nothing"; reason: string }
  | { type: "told"; who: string }
  | { type: "stopped"; reason: string };

/** `people` of all those who came wanted this share most. */
export type Verdict = {
  share: Share;
  total: number;
  people: number;
  all: number;
  /** The rules of whoever clocked out, each held against what is about to happen. */
  checks?: Check[];
};

/** A share with the price of one, in dollars. */
export type Quote = { id: string; name: string; price: number };

export type StreetView = {
  /** How far Stellar had come when this was read. */
  ledger: number;
  workers: WorkerView[];
  meetings: MeetingView[];
  /** The smallest order the broker takes, in dollars. */
  minimum: number;
  /** How much of each currency one dollar buys. Empty if the rates are down. */
  rates: Record<string, number>;
};

/** What someone sees who opened a tipping account of their own. */
export type AccountView = {
  ledger: number;
  me: WorkerView;
  /** Their address on Ethereum, once their rules are signed for Seabe's contracts there. */
  ethereum?: string;
  /** Accounts from before there were rules have none until their owner sets them. */
  rules?: Rules;
  /** All their money that isn't in shares, wherever it was paid out, in dollars. */
  balance: number;
  /** Tips of about a week, newest first. */
  history: { dollars: number; at: string }[];
  shifts: Shift[];
  /** The time zone those times are in. */
  zone: string;
  /** Others with an account, and the seconds until they clock out. */
  around: { work: string; city: string; country: string; seconds: number }[];
  /** Whose agents would sit with theirs if the day ended now. */
  company: { name: string; work: string; place: Place }[];
  /** Their own sample workers who can still spend today, with what they were tipped. */
  samples: { address: string; tips: number }[];
  /** The meetings their agent was at, and what it wrote home after each. */
  meetings: MeetingView[];
  letters: Message[];
  minimum: number;
  rates: Record<string, number>;
};

/** Something only a worker can approve. It is signed on their own device. */
export type Action =
  | {
      kind: "join";
      people: (Person & { address: string; clockOut?: string; zone?: string; rules?: Rules })[];
      /** A street that someone made up. Without one, the person joins the real workers. */
      street?: string;
      /** Whose table these sample workers are for. */
      samplesFor?: string;
    }
  | { kind: "limits"; address: string; dailyMax: number; keep: number }
  /** The same limits for dollars that come from other chains. */
  | { kind: "abroad"; address: string; dailyMax: number; keep: number; abroad: Abroad }
  | { kind: "sell"; address: string; ticker: string; shares: number; isAbroad?: boolean };

/** An action ready to sign: one entry for each worker who has to approve it. */
export type ToSign = { draft: string; entries: string[]; until: number };

/** One journey of someone's dollars, as judges can look it up. No names. */
export type Row = {
  id: string;
  work: string;
  city: string;
  country: string;
  wallet: string;
  dollars: number;
  from: ChainId;
  way: WayId;
  why?: string;
  sent: string;
  landed?: string;
  refused?: Trip["refused"];
  fees?: Fees;
  share?: { name: string; dollars: number; url: string; fee?: number };
};

export type Proof = {
  rows: Row[];
  /** The journeys of whoever is looking. */
  own?: Row[];
  /** What Seabe's contracts themselves have on record, for each way. */
  contracts: { url: string; from: ChainId; way: WayId; moves: number; dollars: number; isEarlier?: true }[];
  /** How many different accounts moved anything. */
  accounts: number;
  shares: Popularity[];
};

/** How many people own a share, and one purchase of it to look up. */
export type Popularity = { name: string; people: number; dollars: number; url: string };
