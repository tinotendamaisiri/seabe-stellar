import { randomBytes } from "node:crypto";
import deployment from "../deployment.json";
import { secondsSince, secondsUntil } from "./clock";
import { type Config, type Limits, read } from "./chain";
import { recall, recallList } from "./locker";
import { noteKey } from "./secrets";
import { cents, fromShares, fromUsd } from "./money";
import { server } from "./network";
import { freshAbroad, readAbroad, waiting } from "./purse";
import { models } from "./models";
import { dollarRates } from "./rates";
import { latestPrice, shareById } from "./shelf";
import { type Abroad, isSigned } from "./terms";
import { canMeet, COMPANY, LIVELY, seat } from "./tables";
import { tipHistory, type Tips, tipsSince } from "./tips";
import type {
  AccountView,
  Holding,
  MeetingView,
  Message,
  Minutes,
  Place,
  PrivateView,
  Reach,
  Rules,
  Shift,
  StreetView,
  WorkerView,
} from "./types";

export type Worker = {
  address: string;
  street: string;
  name: string;
  work: string;
  place: Place;
  currency: string;
  goals: string;
  reach: Reach;
  /** Whether this person opened the account for themselves, or was made up to fill a seat. */
  kind?: "own" | "sample";
  /** Their jobs, if they told us when they clock out, and the time zone of those times. */
  shifts?: Shift[];
  zone?: string;
  /** What they allow their agent to do. Sample workers have none. */
  rules?: Rules;
  /** Their account on other chains, and the rules they signed for it. */
  abroad?: Abroad;
  /** The AI their agent thinks with, if they picked one. */
  model?: string;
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
  /** Dollars from other chains that a meeting has already dealt with. */
  kept?: number;
  /** What went into shares on the last day that something did, from here and abroad. */
  spent?: { day: string; dollars: number };
};

export async function readWorkers(addresses: string[]): Promise<Worker[]> {
  return (await recall<Worker>("worker", addresses)).filter((w) => w !== null);
}

export const workersOn = async (street: string) =>
  readWorkers(await recallList<string>("street", street));

/** People who open an account of their own share a group, up to this many. */
const GROUP_SIZE = 16;

/** People who join at the same moment can each start a group, so more than the newest one is looked at. */
const OPEN_GROUPS = 6;

/** A group with room for one more, or a new one. */
export async function openGroup(): Promise<{ street: string; isNew: boolean }> {
  const newest = (await recallList<string>("streets", "groups")).slice(-OPEN_GROUPS);
  const sizes = await Promise.all(newest.map(async (street) => (await workersOn(street)).length));
  const withRoom = newest.filter((_, i) => sizes[i] < GROUP_SIZE);
  if (withRoom.length > 0) return { street: withRoom[Math.floor(Math.random() * withRoom.length)], isNew: false };
  return { street: randomBytes(16).toString("hex"), isNew: true };
}

/** Where the sample workers of one person are kept, away from everyone else. */
export const samplesOf = (address: string): string => noteKey("samples", address).toString("hex").slice(0, 32);

export async function readDiaries(workers: Worker[]): Promise<Map<string, Diary>> {
  const diaries = await recall<Diary>("diary", workers.map((w) => w.address));
  return new Map(
    workers.map(({ address }, i) => [address, diaries[i] ?? { since: 0, notes: [], messages: [] }]),
  );
}

export const newTips = (diaries: Map<string, Diary>): Promise<Map<string, Tips>> =>
  tipsSince(new Map([...diaries].map(([address, { since }]) => [address, since])));

type Held = [string, { shares: bigint; paid: bigint }][];

export async function readHoldings(address: string): Promise<Holding[]> {
  const [home, abroad] = await Promise.all(
    [deployment.seabe, deployment.abroad].map((id) => read<Held>(id, "get_holdings", { worker: address })),
  );
  const held = [
    ...home.map(([id, held]) => ({ id, ...held, isAbroad: false })),
    ...abroad.map(([id, held]) => ({ id, ...held, isAbroad: true })),
  ];
  return Promise.all(
    held.map(async ({ id, shares, paid, isAbroad }) => {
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
        ...(isAbroad && { isAbroad }),
      };
    }),
  );
}

export const leftToday = async (address: string): Promise<number> =>
  cents(fromUsd(await read<bigint>(deployment.seabe, "left_today", { worker: address })));

export const minimumOrder = async (): Promise<number> =>
  fromUsd((await read<Config>(deployment.seabe, "get_config")).min_order);

const show = (
  { address, name, work, place, currency, reach }: Worker,
  tips: Map<string, Tips>,
  holdings: Holding[],
): WorkerView => {
  const { dollars, count } = tips.get(address)!;
  return { address, name, work, place, currency, reach, tips: dollars, tipCount: count, holdings };
};

/** As many groups as are worth counting on the way to the clock-out. */
const GROUPS_AROUND = 5;

/** Who has an account in the newest groups. */
async function peopleAround(): Promise<Worker[]> {
  const groups = (await recallList<string>("streets", "groups")).slice(-GROUPS_AROUND);
  return (await Promise.all(groups.map(workersOn))).flat();
}

/** People of other groups whose tips are still waiting and who may meet this one. Who clocked out last comes first. */
export async function fromElsewhere(me: Worker, count: number): Promise<Worker[]> {
  const others = (await peopleAround()).filter((w) => w.street !== me.street && w.rules && canMeet(me, w));
  const tips = await newTips(await readDiaries(others));
  const since = ({ shifts = [], zone }: Worker) => (zone ? secondsSince(shifts, zone) : Infinity);
  const waiting = others.filter(({ address }) => tips.get(address)!.dollars > 0).sort((a, b) => since(a) - since(b));
  const found: Worker[] = [];
  for (const worker of waiting) {
    if (found.length === count) break;
    if ((await leftToday(worker.address)) > 0) found.push(worker);
  }
  return found;
}

/** Everyone else with an account, by when they clock out. No names. */
async function readAround(me: Worker): Promise<AccountView["around"]> {
  return (await peopleAround())
    .filter((w) => w.address !== me.address)
    .flatMap(({ shifts = [], zone, place: { city, country } }) =>
      zone
        ? shifts.map(({ work, clockOut }) => ({ work, city, country, seconds: secondsUntil(clockOut, zone) }))
        : [],
    );
}

/** Those who have something to bring to the table, whichever chain it is on. */
async function tipped(workers: Worker[], tips: Map<string, Tips>): Promise<Worker[]> {
  const abroad = await Promise.all(workers.map(waiting));
  return workers.filter(({ address }, i) => tips.get(address)!.dollars > 0 || abroad[i].length > 0);
}

/**
 * What someone with an account of their own sees: themselves, and who their agent can meet.
 * People of other groups are only looked for when someone is `leaving`.
 */
export async function readAccount(me: Worker, leaving = false): Promise<AccountView> {
  const { sequence: ledger } = await server.getLatestLedger();
  const [group, samples] = await Promise.all([workersOn(me.street), workersOn(samplesOf(me.address))]);
  const diaries = await readDiaries([...group, ...samples]);
  const [tips, holdings, meetings, minimum, rates, balance, around, history] = await Promise.all([
    newTips(diaries),
    readHoldings(me.address),
    recallList<string>("meetings", me.street).then((ids) => recall<MeetingView>("meeting", ids)),
    minimumOrder(),
    dollarRates(),
    read<bigint>(deployment.token, "balance", { id: me.address }),
    readAround(me),
    tipHistory(me.address),
  ]);
  const canSpend = async (workers: Worker[]) => {
    const left = await Promise.all(workers.map(({ address }) => leftToday(address)));
    return workers.filter((_, i) => left[i] > 0);
  };
  const others = await tipped(group.filter((w) => w.address !== me.address), tips);
  const purse = await readAbroad(me);
  const fresh = freshAbroad(purse, diaries.get(me.address)!);
  const mine = tips.get(me.address)!;
  // Someone may have sent tips on to another wallet since they got them.
  tips.set(me.address, { ...mine, dollars: cents(Math.min(mine.dollars, fromUsd(balance)) + fresh) });
  const [guests, rested] = await Promise.all([canSpend(others), canSpend(samples)]);
  const near = seat([me, ...guests]).find((t) => t.includes(me))!;
  const away = leaving && near.length <= LIVELY ? await fromElsewhere(me, COMPANY + 1 - near.length) : [];
  const table = seat([...near, ...away]).find((t) => t.includes(me))!;
  return {
    ledger,
    me: show(me, tips, holdings),
    rules: me.rules,
    ethereum: isSigned(me.abroad) ? me.abroad?.address : undefined,
    balance: cents(fromUsd(balance) + purse.total),
    shifts: me.shifts ?? [],
    zone: me.zone ?? "UTC",
    around,
    history,
    company: table.filter((w) => w !== me).map(({ name, work, place }) => ({ name, work, place })),
    // Samples from before someone changed whom their agent may meet can be too far away now.
    samples: rested.filter((sample) => canMeet(me, sample)).map(({ address }) => ({ address, tips: tips.get(address)!.dollars })),
    meetings: meetings
      .filter((m) => m !== null)
      .filter((m) => (JSON.parse(m.minutes) as Minutes).seats.some((s) => s.who === me.address))
      .reverse(),
    letters: diaries.get(me.address)!.messages,
    minimum,
    rates,
  };
}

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
    workers: workers.map((worker, i) => show(worker, tips, holdings[i])),
    meetings: meetings.filter((m) => m !== null).reverse(),
    minimum,
    rates,
  };
}

/** The part that only the worker's own device may ask for. */
export async function readPrivate(worker: Worker): Promise<PrivateView> {
  const { address, goals, model } = worker;
  const choices = models();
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
    model: choices.find(({ id }) => id === model)?.id ?? choices[0].id,
    models: choices,
  };
}
