import deployment from "../deployment.json";
import { type Config, type Limits, read } from "./chain";
import { recall, recallList } from "./locker";
import { cents, fromShares, fromUsd } from "./money";
import { server } from "./network";
import { dollarRates } from "./rates";
import { latestPrice, shareById } from "./shelf";
import { type Tips, tipsSince } from "./tips";
import type { Holding, MeetingView, Message, Place, PrivateView, Reach, StreetView } from "./types";

export type Worker = {
  address: string;
  street: string;
  name: string;
  work: string;
  place: Place;
  currency: string;
  goals: string;
  reach: Reach;
};

/** What an agent carries from one meeting to the next. */
export type Diary = {
  /** Tips up to this ledger have been dealt with. */
  since: number;
  /** Notes the agent wrote to itself. */
  notes: string[];
  messages: Message[];
  /** What the agent took of its person's wishes to the last table. */
  mandate?: string;
};

export async function readWorkers(addresses: string[]): Promise<Worker[]> {
  return (await recall<Worker>("worker", addresses)).filter((w) => w !== null);
}

export const workersOn = async (street: string) =>
  readWorkers(await recallList<string>("street", street));

export async function readDiaries(workers: Worker[]): Promise<Map<string, Diary>> {
  const diaries = await recall<Diary>("diary", workers.map((w) => w.address));
  return new Map(
    workers.map(({ address }, i) => [address, diaries[i] ?? { since: 0, notes: [], messages: [] }]),
  );
}

export const newTips = (diaries: Map<string, Diary>): Promise<Map<string, Tips>> =>
  tipsSince(new Map([...diaries].map(([address, { since }]) => [address, since])));

export async function readHoldings(address: string): Promise<Holding[]> {
  const held = await read<[string, { shares: bigint; paid: bigint }][]>(
    deployment.seabe,
    "get_holdings",
    { worker: address },
  );
  return Promise.all(
    held.map(async ([id, { shares, paid }]) => {
      const [share, latest] = await Promise.all([
        shareById(id).catch(() => null),
        latestPrice(id).catch(() => null),
      ]);
      const count = fromShares(shares);
      return {
        share: share ?? { id, name: id, exchange: "" },
        shares: count,
        paid: fromUsd(paid),
        worth: latest && count * latest.price,
      };
    }),
  );
}

export const leftToday = async (address: string): Promise<number> =>
  cents(fromUsd(await read<bigint>(deployment.seabe, "left_today", { worker: address })));

export const minimumOrder = async (): Promise<number> =>
  fromUsd((await read<Config>(deployment.seabe, "get_config")).min_order);

/** Everything about a street that isn't private to one worker. */
export async function readStreet(street: string): Promise<StreetView> {
  const { sequence: ledger } = await server.getLatestLedger();
  const workers = await workersOn(street);
  const [tips, holdings, meetings, minimum, rates] = await Promise.all([
    readDiaries(workers).then(newTips),
    Promise.all(workers.map(({ address }) => readHoldings(address))),
    recallList<string>("meetings", street).then((ids) => recall<MeetingView>("meeting", ids)),
    minimumOrder(),
    dollarRates(),
  ]);
  return {
    ledger,
    workers: workers.map(({ address, name, work, place, currency, reach }, i) => {
      const { dollars, count } = tips.get(address)!;
      const seen = { address, name, work, place, currency, reach };
      return { ...seen, tips: dollars, tipCount: count, holdings: holdings[i] };
    }),
    meetings: meetings.filter((m) => m !== null).reverse(),
    minimum,
    rates,
  };
}

/** The part that only the worker's own device may ask for. */
export async function readPrivate(worker: Worker): Promise<PrivateView> {
  const { address, goals } = worker;
  const [diaries, limits, balance] = await Promise.all([
    readDiaries([worker]),
    read<Limits>(deployment.seabe, "get_limits", { worker: address }),
    read<bigint>(deployment.token, "balance", { id: address }),
  ]);
  return {
    goals,
    dailyMax: fromUsd(limits.daily_max),
    keep: fromUsd(limits.keep),
    balance: fromUsd(balance),
    messages: [...diaries.get(address)!.messages].reverse(),
    mandate: diaries.get(address)!.mandate ?? "",
  };
}
