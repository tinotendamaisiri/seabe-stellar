import deployment from "../deployment.json";
import { type Brief, decide, lastWord, open, prepare, report, speak, type Table, whatRan } from "./agent";
import { isOutOfCredit } from "./ai";
import { BadRequest } from "./errors";
import { inDollars } from "./lumens";
import { explorerTx, shortWallet } from "./explorer";
import { Refusal, write } from "./chain";
import { recall, recallList, save } from "./locker";
import { askTooMuch, bringAll, finishTrips } from "./journey";
import { arrived, freshAbroad, readAbroad, spendable, spentWith, split } from "./purse";
import { cents, fromShares, showShares, showUsd, usd, SHARE_UNIT } from "./money";
import { server } from "./network";
import { dollarRates } from "./rates";
import { check, namedIn } from "./rules";
import { agentKey, fingerprint, lock, unlock } from "./secrets";
import { latestPrice, sharesNamed, tradedToday } from "./shelf";
import { quoteNow } from "./sign";
import { COMPANY, LIVELY, seat } from "./tables";
import { allowed, atLeast, headsOf, type Pool, winner } from "./tally";
import type { Bought, Decision, Line, Minutes, Place, Quote, Reach, Seat, Share, Step, Trip } from "./types";
import {
  fromElsewhere,
  leftToday,
  minimumOrder,
  newTips,
  readDiaries,
  readHoldings,
  samplesOf,
  type Worker,
  workersOn,
} from "./workers";

/** Times that everyone can answer after the opening, unless all agree sooner. */
const ROUNDS = 2;
/** Whoever hasn't found an idea after this long is passed over. */
const HOMEWORK_MS = 30_000;
/** After this long nobody speaks any more, and the agents decide with what they have. */
const TALK_MS = 30_000;
/** Once two thirds have spoken, the others get this much longer. */
const GRACE_MS = 6_000;
/** An agent that takes longer to decide is held to what it said last. */
const DECIDE_MS = 20_000;
/** The server stops after five minutes. By now the dollars have to be there, or the order goes without them. */
const JOURNEY_MS = 200_000;
/** A meeting that paused can go on for this long, while its prices and tips are still true. */
const TICKET_MS = 10 * 60_000;
/** The smallest order for dollars from other chains, as `deploy.ts` set it. */
const MIN_ABROAD = 0.25;
/** The price may rise this much while the deal is being signed. */
const MAX_RISE = 1.01;

/**
 * What the AI answers for one agent, or null if it fails. The others can go on
 * without that agent, unless there is no credit left for anyone.
 */
const attempt = <T>(answer: Promise<T>): Promise<T | null> =>
  answer.catch((error) => {
    if (isOutOfCredit(error)) throw error;
    console.error(error);
    return null;
  });

type Invited = { place: Place; reach: Reach; brief: Brief };

/** Everyone of these who has something to bring, with what their agent has to know. */
async function invite(workers: Worker[], leaving?: { address: string; job: string }): Promise<Invited[]> {
  await Promise.all(workers.map(finishTrips));
  const diaries = await readDiaries(workers);
  const tips = await newTips(diaries);
  const purses = new Map(await Promise.all(workers.map(async (w) => [w.address, await readAbroad(w)] as const)));
  const abroadOf = (address: string) => freshAbroad(purses.get(address)!, diaries.get(address)!);
  return Promise.all(
    workers
      .filter(({ address }) => tips.get(address)!.dollars + abroadOf(address) > 0)
      .map(async (known) => {
        const { address, place, reach } = known;
        // Someone with two jobs comes as what they were working as today.
        const worker = address === leaving?.address ? { ...known, work: leaving.job || known.work } : known;
        const [left, holdings] = await Promise.all([leftToday(address), readHoldings(address)]);
        const [here, abroad] = [tips.get(address)!, abroadOf(address)];
        const earned = { dollars: cents(here.dollars + abroad), count: here.count + (abroad > 0 ? 1 : 0) };
        const diary = diaries.get(address)!;
        const isReady = known.kind !== "own" || known.rules !== undefined;
        const canSpend = isReady ? spendable(known, diary, { home: here.dollars, left, abroad }) : 0;
        const home = Math.min(here.dollars, left);
        const purse = purses.get(address)!;
        const brief: Brief = { worker, diary, tips: earned, canSpend, home, purse, holdings, mandate: "", ran: new Set() };
        return { place, reach, brief };
      }),
  );
}

/**
 * Ends the day on one street. Agents whose people were tipped are seated with
 * the others their people allow, and every table holds its own meeting.
 *
 * With `leaving`, only that worker clocks out of a job, and whoever sits with them. If too few
 * people of their group can, others whose tips are waiting come, and then their sample workers.
 */
export async function* endDay(
  street: string,
  leaving?: { address: string; job: string },
  leastEach?: number,
): AsyncGenerator<Step> {
  const me = leaving?.address;
  const [workers, held, minimum, rates, market] = await Promise.all([
    Promise.all([workersOn(street), me ? workersOn(samplesOf(me)) : []]).then((all) => all.flat()),
    recallList<string>("meetings", street),
    minimumOrder(),
    dollarRates(),
    // Only something to look at, so the evening goes on without it.
    tradedToday().catch((error) => {
      console.error(error);
      return [];
    }),
  ]);
  const guests = await invite(workers, leaving);
  const funded = guests.filter(({ brief }) => brief.canSpend > 0);
  const isReal = ({ brief }: Invited) => brief.worker.kind !== "sample";
  const isMe = ({ brief }: Invited) => brief.worker.address === me;
  let tables = seat(funded.filter(isReal));
  if (me) {
    tables = tables.filter((table) => table.some(isMe));
    const fill = (more: Invited[]) => {
      tables = seat([...tables[0], ...more.filter(({ brief }) => brief.canSpend > 0)]).filter((table) => table.some(isMe));
    };
    // People from other groups come first, and sample workers only where those are missing too.
    if (tables[0] && tables[0].length <= LIVELY) {
      const { worker } = tables[0].find(isMe)!.brief;
      fill(await invite(await fromElsewhere(worker, COMPANY + 1 - tables[0].length)));
    }
    if (tables[0] && tables[0].length <= LIVELY) fill(funded.filter((guest) => !isReal(guest)));
  }
  const absent = [
    ...guests.filter((guest) => guest.brief.canSpend === 0 && (!me || isMe(guest))).map((g) => ({ ...g, why: g.brief.worker.kind === "own" && !g.brief.worker.rules ? ("rules" as const) : ("limits" as const) })),
    ...tables.filter((t) => t.length === 1).flatMap((t) => t.map((g) => ({ ...g, why: "alone" as const }))),
  ];
  if (absent.length > 0) {
    yield { type: "absent", people: absent.map(({ brief, why }) => ({ name: brief.worker.name, why })) };
  }
  for (const [i, guests] of tables.filter((guests) => guests.length > 1).entries()) {
    const briefs = guests.map((g) => g.brief);
    const who = briefs.map((b) => b.worker.address).sort();
    // The same people closing the same day twice hold the same meeting, and the
    // contract lets a meeting buy only once.
    const id = fingerprint([street, held.length + i, ...who].join("\n")).toString("hex");
    yield* meet(id, street, { briefs, minimum: lowest(briefs, minimum), leastEach, rates, end: 0 }, market, me);
  }
  if (tables.length === 0 && absent.length === 0) {
    yield { type: "nothing", reason: "Nobody has new tips, so there is nothing to talk about." };
  }
}

/** The smallest order that anyone's dollars can go into. */
const lowest = (briefs: Brief[], minimum: number) =>
  briefs.some(({ canSpend, home }) => canSpend > home) ? Math.min(minimum, MIN_ABROAD) : minimum;

async function* meet(id: string, street: string, table: Table, market: Quote[], me?: string): AsyncGenerator<Step> {
  const seats: Seat[] = table.briefs.map(({ worker: { address, name, work, place, kind }, canSpend }) => ({
    who: address,
    ...{ name, work, place, canSpend },
    ...(kind === "sample" && { isSample: true }),
  }));
  yield { type: "seated", meeting: id, seats, minimum: table.minimum, market };

  const lines: Line[] = [];
  yield* openings(table, lines);
  yield* talk(table, lines);

  yield { type: "deciding" };
  // A company that someone's rules name is always up for the vote, even if the talk passed it by.
  const named = await sharesNamed(table.briefs.flatMap(({ worker: { rules } }) => (rules ? namedIn(rules) : [])));
  const backed = lines.flatMap(({ backs }) => backs ?? []);
  const choices = [...new Map([...backed, ...named].map((share) => [share.id, share])).values()];
  const heads = new Map(seats.map((seat) => [seat.who, headsOf(seat)]));
  const decisions = (choices.length > 0 ? await collect(table, lines, choices) : []).map((decision) => ({
    ...decision,
    heads: heads.get(decision.who),
  }));
  yield { type: "decided", decisions };

  const at = new Date().toISOString();
  const pool = winner(decisions, table.minimum);
  const share = choices.find((c) => c.id === pool?.ticker);
  const price = share && (await latestPrice(share.id))?.price;
  const outcome: Minutes["outcome"] =
    pool && share && price
      ? { share, price }
      : { nothing: whyNothing(decisions, table.minimum, choices, share) };
  const minutes = JSON.stringify({ id, at, seats, lines, decisions, outcome, ...(table.leastEach && { leastEach: table.leastEach }) } satisfies Minutes);

  const plan: Plan = {
    ...{ id, street, at, minutes, lines, decisions },
    briefs: table.briefs.map((brief) => ({ ...brief, ran: [...brief.ran] })),
    limits: { minimum: table.minimum, leastEach: table.leastEach },
    ...("nothing" in outcome ? { nothing: outcome.nothing } : { order: { share: outcome.share, parts: pool!.parts } }),
  };
  if (pool && share && price) {
    const all = [...heads.values()].reduce((sum, count) => sum + count, 0);
    const mine = table.briefs.find(({ worker }) => worker.address === me);
    const decided = decisions.find(({ who }) => who === me);
    const checks =
      mine?.worker.rules &&
      check(mine.worker.rules, {
        tips: mine.tips.dollars,
        amount: pool.parts.find(({ who }) => who === me)?.amount ?? 0,
        share: share.name,
        isNamed: (await sharesNamed(namedIn(mine.worker.rules))).some(({ id }) => id === share.id),
        vote: choices.find(({ id }) => id === decided?.vote)?.name,
        isRefused: decided !== undefined && !(share.id in decided.amounts),
      });
    yield { type: "buying", verdict: { share, total: pool.total, people: pool.people, all, ...(checks && { checks }) } };
  }
  // Someone who watches asks for the rest, so that the money gets a server with all its time left.
  if (me) yield { type: "paused", ticket: lock(plan).toString("base64url") };
  else yield* carryOut(plan);
}

/** What the agents agreed on, before any money has moved. */
type Plan = Omit<Record, "trips"> &
  Pick<Minutes, "lines" | "decisions"> & {
    briefs: (Omit<Brief, "ran"> & { ran: string[] })[];
    limits: Pick<Table, "minimum" | "leastEach">;
    order?: { share: Share; parts: Pool["parts"] };
    nothing?: string;
  };

/** Goes on where a meeting paused. The ticket was locked by us, so nobody can have changed it. */
export async function* resume(ticket: string, address: string): AsyncGenerator<Step> {
  const plan = unlock<Plan>(Buffer.from(ticket, "base64url"));
  if (!plan?.briefs.some(({ worker }) => worker.address === address)) throw new BadRequest("That isn’t your meeting.", 403);
  if (Date.now() - Date.parse(plan.at) > TICKET_MS) throw new BadRequest("That meeting is over. Clock out again.");
  const [known] = await recall("meeting", [plan.id]);
  if (known) throw new BadRequest("That meeting has been held already.");
  yield* carryOut(plan);
}

/** Moves the money, buys the share, and tells everyone. */
async function* carryOut({ briefs, limits, order, nothing = "", lines, decisions, ...record }: Plan): AsyncGenerator<Step> {
  const table: Table = {
    ...limits,
    briefs: briefs.map((brief) => ({ ...brief, ran: new Set(brief.ran) })),
    rates: await dollarRates(),
    end: Date.now() + JOURNEY_MS,
  };
  const trips: Trip[] = [];
  let bought: Bought | null = null;
  let result = nothing;
  if (order) {
    try {
      for await (const trip of gather(record.id, order.parts, table)) {
        trips.push(trip);
        yield { type: "moved", trip };
      }
      bought = await buyAll(record.id, record.minutes, order.share, order.parts, table);
      if (bought) yield { type: "bought", bought };
      else result = "Too few dollars came together in time for an order, so nothing was bought tonight.";
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      result = `The contract refused the purchase (${error.code}). All the money stayed where it was.`;
    }
  }
  if (!bought) yield { type: "nothing", reason: result };

  yield* tellEveryone(table, { lines, decisions }, bought, result, { ...record, trips: lastOf(trips) });
}

/** Where each journey ended. */
const lastOf = (trips: Trip[]) => [...new Map(trips.map((trip) => [`${trip.who}:${trip.from}`, trip])).values()];

/**
 * Once the agents have decided, the dollars on other chains set out. An agent
 * whose person's limit is below tonight's least asks all the same, so that
 * everyone can see the contract hold it to the rules.
 */
async function* gather(id: string, parts: Pool["parts"], { briefs, leastEach = 0, end }: Table): AsyncGenerator<Trip> {
  const decision = `0x${id}` as const;
  const travellers = parts.flatMap(({ who, amount }) => {
    const { worker, ran, home, purse } = briefs.find((b) => b.worker.address === who)!;
    const { fromAbroad } = split(amount, home);
    return fromAbroad > 0 ? [{ worker, ran, purse, dollars: fromAbroad }] : [];
  });
  for (const { worker, purse, canSpend } of briefs) {
    const from = purse.there.find(({ dollars }) => dollars >= leastEach);
    if (!worker.rules || !from || canSpend >= leastEach || worker.rules.dailyMax >= leastEach) continue;
    yield await askTooMuch(worker, from.id, leastEach, decision);
  }
  yield* bringAll(travellers, decision, end);
}

/** A line as everyone hears it, with what the share in it costs. */
async function said(line: Line): Promise<Step> {
  const price = line.backs && (await latestPrice(line.backs.id).catch(() => null))?.price;
  return { type: "said", line, ...(price && { price }) };
}

const NO_MANDATE = "You couldn't read their wishes tonight, so keep their money out.";

/** Everyone prepares at the same time and hears the others only afterwards. */
async function* openings(table: Table, lines: Line[]): AsyncGenerator<Step> {
  yield* together(table, lines, HOMEWORK_MS, (brief) => prepareAndOpen(brief, table));
  if (lines.length === 0) throw new Error("No agent could prepare");
}

/**
 * Has all agents speak at the same time. They are heard in the order they are
 * ready, and whoever isn't ready in time is passed over.
 */
async function* together(
  { briefs }: Table,
  lines: Line[],
  milliseconds: number,
  speech: (brief: Brief) => Promise<Line | null>,
): AsyncGenerator<Step> {
  for (const { worker } of briefs) yield { type: "speaking", who: worker.address };
  let end = Date.now() + milliseconds;
  const speaking = new Map(briefs.map((brief) => [brief, speech(brief).then((line) => ({ brief, line }))]));
  while (speaking.size > 0) {
    const next = await within(Promise.race(speaking.values()), end - Date.now());
    if (!next) break;
    speaking.delete(next.brief);
    if (speaking.size <= briefs.length / 3) end = Math.min(end, Date.now() + GRACE_MS);
    if (next.line) lines.push(next.line);
    yield next.line ? await said(next.line) : { type: "silent", who: next.brief.worker.address };
  }
  for (const { worker } of speaking.keys()) yield { type: "silent", who: worker.address };
}

/** What comes of it in time, or null. */
function within<T>(answer: Promise<T>, milliseconds: number): Promise<T | null> {
  let timer: NodeJS.Timeout;
  const late = new Promise<null>((done) => (timer = setTimeout(done, Math.max(0, milliseconds), null)));
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

async function prepareAndOpen(brief: Brief, table: Table): Promise<Line | null> {
  const { worker } = brief;
  // Samples have no private life to keep off the table.
  brief.mandate = worker.kind === "sample" ? worker.goals : NO_MANDATE;
  if (worker.kind !== "sample") brief.mandate = (await attempt(prepare(brief))) || NO_MANDATE;
  return attempt(open(brief, table));
}

/**
 * Everyone answers what the others said, until all back the same share or
 * nobody moves any more. In each round they have heard all of the one before.
 */
async function* talk(table: Table, lines: Line[]): AsyncGenerator<Step> {
  /** What each agent backs, going by the last thing it said. */
  const stands = () => [...new Map(lines.map(({ who, backs }) => [who, backs?.id])).values()];
  const end = Date.now() + TALK_MS;
  for (let round = 0; round < ROUNDS && Date.now() < end; round++) {
    const before = [...stands()].map(String).sort().join();
    const heard = [...lines];
    yield* together(table, lines, end - Date.now(), (brief) => attempt(speak(brief, table, heard)));
    const now = stands();
    if (new Set(now).size === 1 || now.map(String).sort().join() === before) return;
  }
}

async function collect(table: Table, lines: Line[], choices: Share[]): Promise<Decision[]> {
  return Promise.all(
    table.briefs.map(async (brief) => {
      const { address: who, name } = brief.worker;
      const why = "My line went dead before I could decide, so the money stays where it is.";
      const silent: Decision = { who, name, amounts: {}, why };
      const wish =
        (await within(attempt(decide(brief, table, lines, choices)), DECIDE_MS)) ?? (await lastWord(brief, lines)) ?? silent;
      const decision = table.leastEach ? atLeast(wish, table.leastEach, brief.canSpend) : wish;
      const amounts = Object.entries(decision.amounts).map(
        ([id, dollars]) => [id, allowed(dollars, brief.canSpend)] as const,
      );
      return { ...decision, amounts: Object.fromEntries(amounts), ai: whatRan(brief) };
    }),
  );
}

function whyNothing(
  decisions: Decision[],
  minimum: number,
  choices: Share[],
  unpriced?: Share,
): string {
  if (unpriced) return `The broker has no price for ${unpriced.name} right now. Everyone keeps their tips.`;
  const pool = winner(decisions, 0);
  if (!pool) return "Every agent kept its person’s money out. Everyone keeps their tips.";
  const name = choices.find((c) => c.id === pool.ticker)?.name ?? pool.ticker;
  return (
    `Most people wanted ${name}, but only ${showUsd(pool.total)} came together, and the broker takes no order ` +
    `under ${showUsd(minimum)}. Everyone keeps their tips.`
  );
}

/**
 * Tips on Stellar and dollars from other chains are held by two contracts, so
 * a table with both buys the same share in each. Null if no order was large enough.
 */
async function buyAll(id: string, minutes: string, share: Share, parts: Pool["parts"], table: Table): Promise<Bought | null> {
  const divided = await Promise.all(
    parts.map(async ({ who, amount }) => {
      const { fromHome, fromAbroad } = split(amount, table.briefs.find((b) => b.worker.address === who)!.home);
      // Circle keeps a hundredth of a percent, so this can be a little less than what set out.
      return { who, fromHome, fromAbroad: fromAbroad > 0 ? Math.min(fromAbroad, await arrived(who)) : 0 };
    }),
  );
  const orders = [
    { contract: deployment.seabe, least: await minimumOrder(), parts: divided.map(({ who, fromHome }) => ({ who, amount: fromHome })) },
    { contract: deployment.abroad, least: MIN_ABROAD, parts: divided.map(({ who, fromAbroad }) => ({ who, amount: fromAbroad })) },
  ]
    .map((order) => ({ ...order, parts: order.parts.filter(({ amount }) => amount > 0) }))
    .filter(({ parts, least }) => parts.length > 0 && parts.reduce((sum, { amount }) => sum + amount, 0) >= least);
  const tried = await Promise.allSettled(
    orders.map(async ({ contract, parts }): Promise<Bought> => {
      const one = await buy(contract, id, minutes, share, parts, table);
      return contract === deployment.abroad ? { ...one, abroadUrl: one.url } : one;
    }),
  );
  // One order can go through without the other.
  const [first, second] = tried.flatMap((one) => (one.status === "fulfilled" ? [one.value] : []));
  const failed = tried.find((one) => one.status === "rejected");
  if (failed && !first) throw failed.reason;
  if (failed) console.error(failed.reason);
  if (!first || !second) return first ?? null;
  const owners = [...new Set([...first.parts, ...second.parts].map(({ who }) => who))];
  return {
    ...first,
    abroadUrl: second.url,
    ...(first.fee !== undefined && second.fee !== undefined && { fee: first.fee + second.fee }),
    total: first.total + second.total,
    parts: owners.map((who) => {
      const both = [first, second].flatMap(({ parts }) => parts.filter((part) => part.who === who));
      const sum = (of: "amount" | "shares") => both.reduce((total, part) => total + part[of], 0);
      return { ...both[0], amount: sum("amount"), shares: sum("shares") };
    }),
  };
}

/** Every agent who is in signs the same deal, and the contract does the rest. */
async function buy(
  contract: string,
  id: string,
  minutes: string,
  share: Share,
  parts: { who: string; amount: number }[],
  { briefs }: Table,
): Promise<Bought> {
  const { price, closedSince } = await quoteNow(share.id, contract);
  const { hash, lumens } = await write(
    "agent",
    contract,
    "buy",
    {
      deal: {
        meeting: Buffer.from(id, "hex"),
        minutes: fingerprint(minutes),
        ticker: share.id,
        max_price: usd(price * MAX_RISE),
      },
      parts: parts.map(({ who, amount }) => ({ worker: who, amount: usd(amount) })),
    },
    parts.map(({ who }) => agentKey(who)),
  );
  const fee = await inDollars(lumens);
  return {
    ...(fee !== undefined && { fee }),
    share,
    price,
    closedSince,
    total: parts.reduce((sum, { amount }) => sum + amount, 0),
    url: explorerTx(hash),
    parts: parts.map(({ who, amount }) => ({
      who,
      name: briefs.find((b) => b.worker.address === who)!.worker.name,
      amount,
      // Worked out as in the contract.
      shares: fromShares((usd(amount) * BigInt(SHARE_UNIT)) / usd(price)),
    })),
  };
}

type Record = { id: string; street: string; at: string; minutes: string; trips: Trip[] };

async function* tellEveryone(
  table: Table,
  said: Pick<Minutes, "lines" | "decisions">,
  bought: Bought | null,
  nothing: string,
  { id, street, at, minutes, trips }: Record,
): AsyncGenerator<Step> {
  const ledger = (await server.getLatestLedger()).sequence;
  const resultFor = ({ worker }: Brief) => {
    if (!bought) return nothing;
    const deal = `The table bought ${bought.share.name} for ${showUsd(bought.total)}.`;
    const part = bought.parts.find((p) => p.who === worker.address);
    return part
      ? `${deal} ${showUsd(part.amount)} of it is ${worker.name}’s, which is ${showShares(part.shares)} shares, on record for the Stellar wallet ${shortWallet(worker.address)}.`
      : `${deal} None of ${worker.name}’s money is in it, and all their tips stay in their account.`;
  };
  const entries = await Promise.all(
    table.briefs.map(async (brief) => {
      const { worker, diary } = brief;
      const result = resultFor(brief);
      const part = bought?.parts.find((p) => p.who === worker.address);
      const kept = part && worker.abroad ? (await readAbroad(worker)).total : diary.kept;
      const write = ({ message, note }: { message: string; note: string }) => ({
        kind: "diary" as const,
        about: worker.address,
        value: {
          // Tips that nobody put to work wait for the next meeting.
          since: part ? ledger : diary.since,
          notes: [...diary.notes, note].slice(-10),
          messages: [...diary.messages, { meeting: id, at, result, text: message }].slice(-20),
          mandate: brief.mandate,
          ...(kept !== undefined && { kept }),
          ...(part ? { spent: spentWith(diary, part.amount) } : diary.spent && { spent: diary.spent }),
        },
      });
      return { brief, result, write };
    }),
  );
  // Whoever came from another group finds the evening in their own account too.
  const own = table.briefs.filter(({ worker }) => worker.kind !== "sample");
  const streets = new Set([street, ...own.map(({ worker }) => worker.street)]);
  // The money has moved by now, so the bare facts are saved before anyone waits for an AI again.
  await save(
    [
      ...entries.map(({ result, write }) => write({ message: result, note: result })),
      { kind: "meeting", about: id, value: { id, minutes, bought, ...(trips.length > 0 && { trips }) } },
    ],
    [
      ...[...streets].map((about) => ({ kind: "meetings" as const, about, value: id })),
      ...(trips.length > 0 ? [{ kind: "trips" as const, about: "all", value: id }] : []),
    ],
  );
  // Nobody reads the letters of sample workers.
  const letters = await Promise.all(
    entries
      .filter(({ brief }) => brief.worker.kind !== "sample")
      .map(async ({ brief, result, write }) => {
        const letter = await attempt(report(brief, table, said, result)).catch(() => null);
        return letter ? [write(letter)] : [];
      }),
  );
  if (letters.flat().length > 0) await save(letters.flat()).catch(console.error);
  for (const { brief } of entries) yield { type: "told", who: brief.worker.address };
}
