import deployment from "../deployment.json";
import { type Brief, decide, open, prepare, report, speak, type Table, whatRan } from "./agent";
import { isOutOfCredit } from "./ai";
import { explorerTx, shortWallet } from "./explorer";
import { Refusal, write } from "./chain";
import { recallList, save } from "./locker";
import { askTooMuch, bringAll, finishTrips } from "./journey";
import { arrived, freshAbroad, readAbroad, spendable, spentWith, split } from "./purse";
import { cents, fromShares, showShares, showUsd, usd, SHARE_UNIT } from "./money";
import { server } from "./network";
import { dollarRates } from "./rates";
import { check, namedIn } from "./rules";
import { agentKey, fingerprint } from "./secrets";
import { latestPrice, sharesNamed, tradedToday } from "./shelf";
import { quoteNow } from "./sign";
import { LIVELY, seat } from "./tables";
import { allowed, atLeast, headsOf, type Pool, winner } from "./tally";
import type { Bought, Decision, Line, Minutes, Quote, Seat, Share, Step, Trip } from "./types";
import { leftToday, minimumOrder, newTips, readDiaries, readHoldings, samplesOf, workersOn } from "./workers";

/** Turns each agent gets after the opening, unless everyone agrees sooner. */
const ROUNDS = 3;
/** After this long nobody starts another round, so that time is left to buy before the server stops. */
const TALK_MS = 150_000;
/** The server stops an evening after five minutes. By now the dollars have to be there, or the order goes without them. */
const EVENING_MS = 245_000;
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

/**
 * Ends the day on one street. Agents whose people were tipped are seated with
 * the others their people allow, and every table holds its own meeting.
 *
 * With `leaving`, only that worker clocks out of a job, and whoever sits with them. If too few
 * real people can, their sample workers do too.
 */
export async function* endDay(
  street: string,
  leaving?: { address: string; job: string },
  leastEach?: number,
): AsyncGenerator<Step> {
  const me = leaving?.address;
  const end = Date.now() + EVENING_MS;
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
  await Promise.all(workers.map(finishTrips));
  const diaries = await readDiaries(workers);
  const tips = await newTips(diaries);
  const purses = new Map(await Promise.all(workers.map(async (w) => [w.address, await readAbroad(w)] as const)));
  const abroadOf = (address: string) => freshAbroad(purses.get(address)!, diaries.get(address)!);
  const guests = await Promise.all(
    workers
      .filter(({ address }) => tips.get(address)!.dollars + abroadOf(address) > 0)
      .map(async (known) => {
        const { address, place, reach } = known;
        // Someone with two jobs comes as what they were working as today.
        const worker = address === me ? { ...known, work: leaving?.job || known.work } : known;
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

  const funded = guests.filter(({ brief }) => brief.canSpend > 0);
  const isReal = ({ brief }: (typeof guests)[number]) => brief.worker.kind !== "sample";
  const isMe = ({ brief }: (typeof guests)[number]) => brief.worker.address === me;
  let tables = seat(funded.filter(isReal));
  if (me) {
    tables = tables.filter((table) => table.some(isMe));
    if (tables[0] && tables[0].length <= LIVELY) {
      const company = funded.filter((guest) => !isReal(guest));
      tables = seat([...tables[0], ...company]).filter((table) => table.some(isMe));
    }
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
    yield* meet(id, street, { briefs, minimum: lowest(briefs, minimum), leastEach, rates, end }, market, me);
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
  const trips: Trip[] = [];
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

  let bought: Bought | null = null;
  let result = "nothing" in outcome ? outcome.nothing : "";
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
    try {
      for await (const trip of gather(id, pool.parts, table)) {
        trips.push(trip);
        yield { type: "moved", trip };
      }
      bought = await buyAll(id, minutes, share, pool.parts, table);
      if (bought) yield { type: "bought", bought };
      else result = "Too few dollars came together in time for an order, so nothing was bought tonight.";
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      result = `The contract refused the purchase (${error.code}). All the money stayed where it was.`;
    }
  }
  if (!bought) yield { type: "nothing", reason: result };

  yield* tellEveryone(table, { lines, decisions }, bought, result, { id, street, at, minutes, trips: lastOf(trips) });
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
  for (const { worker } of table.briefs) yield { type: "speaking", who: worker.address };
  const opening = new Map(
    table.briefs.map((brief) => [brief, prepareAndOpen(brief, table).then((line) => ({ brief, line }))]),
  );
  // They are heard in the order they are ready, so that nobody waits for the slowest.
  while (opening.size > 0) {
    const { brief, line } = await Promise.race(opening.values());
    opening.delete(brief);
    if (line) lines.push(line);
    yield line ? await said(line) : { type: "silent", who: brief.worker.address };
  }
  if (lines.length === 0) throw new Error("No agent could prepare");
}

async function prepareAndOpen(brief: Brief, table: Table): Promise<Line | null> {
  const { worker } = brief;
  // Samples have no private life to keep off the table.
  brief.mandate = worker.kind === "sample" ? worker.goals : (await attempt(prepare(brief))) || NO_MANDATE;
  return attempt(open(brief, table));
}

/** Goes around the table until everyone backs the same share or nobody moves any more. */
async function* talk(table: Table, lines: Line[]): AsyncGenerator<Step> {
  const count = table.briefs.length;
  /** What each agent backs, going by the last thing it said. */
  const latest = () => new Map(lines.map(({ who, backs }) => [who, backs?.id]));
  const stands = () => [...latest()].map(String).sort().join();
  const agreed = () => new Set(latest().values()).size === 1;
  const end = Date.now() + TALK_MS;
  for (let round = 0; round < ROUNDS && Date.now() < end; round++) {
    const before = stands();
    for (let turn = 0; turn < count; turn++) {
      // Someone else starts each round, so that nobody always has the last word.
      const brief = table.briefs[(round + turn) % count];
      yield { type: "speaking", who: brief.worker.address };
      const line = await attempt(speak(brief, table, lines));
      if (!line) {
        yield { type: "silent", who: brief.worker.address };
        continue;
      }
      lines.push(line);
      yield await said(line);
    }
    if (agreed() || stands() === before) return;
  }
}

async function collect(table: Table, lines: Line[], choices: Share[]): Promise<Decision[]> {
  return Promise.all(
    table.briefs.map(async (brief) => {
      const { address: who, name } = brief.worker;
      const why = "My line went dead before I could decide, so the money stays where it is.";
      const silent: Decision = { who, name, amounts: {}, why };
      const wish = (await attempt(decide(brief, table, lines, choices))) ?? silent;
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
  const bought: Bought[] = [];
  for (const { contract, parts } of orders) {
    const one = await buy(contract, id, minutes, share, parts, table);
    bought.push(contract === deployment.abroad ? { ...one, abroadUrl: one.url } : one);
  }
  const [first, second] = bought;
  if (!first || !second) return first ?? null;
  const owners = [...new Set([...first.parts, ...second.parts].map(({ who }) => who))];
  return {
    ...first,
    abroadUrl: second.url,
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
  const { hash } = await write(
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
  return {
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
  const diaries = await Promise.all(
    table.briefs.map(async (brief) => {
      const { worker, diary } = brief;
      const result = resultFor(brief);
      // The money has moved by now, so a hiccup of the AI must not lose the record.
      const bare = { message: result, note: result };
      // Nobody reads the letters of sample workers.
      const { message, note } =
        worker.kind === "sample" ? bare : await report(brief, table, said, result).catch(() => bare);
      const part = bought?.parts.find((p) => p.who === worker.address);
      const isIn = part !== undefined;
      const kept = isIn && worker.abroad ? (await readAbroad(worker)).total : diary.kept;
      const letter = { meeting: id, at, result, text: message };
      return {
        kind: "diary" as const,
        about: worker.address,
        value: {
          // Tips that nobody put to work wait for the next meeting.
          since: isIn ? ledger : diary.since,
          notes: [...diary.notes, note].slice(-10),
          messages: [...diary.messages, letter].slice(-20),
          mandate: brief.mandate,
          ...(kept !== undefined && { kept }),
          ...(part ? { spent: spentWith(diary, part.amount) } : diary.spent && { spent: diary.spent }),
        },
      };
    }),
  );
  await save(
    [...diaries, { kind: "meeting", about: id, value: { id, minutes, bought, ...(trips.length > 0 && { trips }) } }],
    [
      { kind: "meetings", about: street, value: id },
      ...(trips.length > 0 ? [{ kind: "trips" as const, about: "all", value: id }] : []),
    ],
  );
  for (const { about } of diaries) yield { type: "told", who: about };
}
