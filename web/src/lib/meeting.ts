import deployment from "../deployment.json";
import { type Brief, decide, open, prepare, report, speak, type Table } from "./agent";
import { isOutOfCredit } from "./ai";
import { explorerTx } from "./explorer";
import { Refusal, write } from "./chain";
import { recall, recallList, save } from "./locker";
import { fromShares, showShares, showUsd, usd, SHARE_UNIT } from "./money";
import { server } from "./network";
import { dollarRates } from "./rates";
import { agentKey, fingerprint, lock, unlock } from "./secrets";
import { latestPrice } from "./shelf";
import { quoteNow } from "./sign";
import { LIVELY, seat } from "./tables";
import { allowed, winner } from "./tally";
import type { Bought, Decision, Line, MeetingView, Minutes, Seat, Share, Step } from "./types";
import { leftToday, minimumOrder, newTips, readDiaries, readHoldings, samplesOf, workersOn } from "./workers";

/** Turns each agent gets after the opening, unless everyone agrees sooner. */
const ROUNDS = 3;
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
): AsyncGenerator<Step> {
  const me = leaving?.address;
  const [workers, held, minimum, rates] = await Promise.all([
    Promise.all([workersOn(street), me ? workersOn(samplesOf(me)) : []]).then((all) => all.flat()),
    recallList<string>("meetings", street),
    minimumOrder(),
    dollarRates(),
  ]);
  const diaries = await readDiaries(workers);
  const tips = await newTips(diaries);
  const guests = await Promise.all(
    workers
      .filter(({ address }) => tips.get(address)!.dollars > 0)
      .map(async (known) => {
        const { address, place, reach } = known;
        // Someone with two jobs comes as what they were working as today.
        const worker = address === me ? { ...known, work: leaving?.job || known.work } : known;
        const [left, holdings] = await Promise.all([leftToday(address), readHoldings(address)]);
        const earned = tips.get(address)!;
        const canSpend = allowed(earned.dollars, left);
        const diary = diaries.get(address)!;
        const brief: Brief = { worker, diary, tips: earned, canSpend, holdings, mandate: "" };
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
    ...guests.filter((guest) => guest.brief.canSpend === 0 && (!me || isMe(guest))).map((g) => ({ ...g, why: "limits" as const })),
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
    yield* meet(id, street, { briefs, minimum, rates }, me);
  }
  if (tables.length === 0 && absent.length === 0) {
    yield { type: "nothing", reason: "Nobody has new tips, so there is nothing to talk about." };
  }
}

/** A meeting whose talk is over. */
type Talked = {
  id: string;
  street: string;
  table: Table;
  at: string;
  seats: Seat[];
  lines: Line[];
  decisions: Decision[];
  choices: Share[];
  answer?: Minutes["answer"];
};

async function* meet(id: string, street: string, table: Table, me?: string): AsyncGenerator<Step> {
  const seats: Seat[] = table.briefs.map(({ worker: { address, name, work, place, kind }, canSpend }) => ({
    who: address,
    ...{ name, work, place, canSpend },
    ...(kind === "sample" && { isSample: true }),
  }));
  yield { type: "seated", meeting: id, seats, minimum: table.minimum };

  const lines: Line[] = [];
  yield* openings(table, lines);
  yield* talk(table, lines);

  yield { type: "deciding" };
  const choices = [...new Map(lines.flatMap(({ backs }) => (backs ? [[backs.id, backs]] : []))).values()];
  const decisions = choices.length > 0 ? await collect(table, lines, choices) : [];
  yield { type: "decided", decisions };

  const talked: Talked = { id, street, table, at: new Date().toISOString(), seats, lines, decisions, choices };
  const pool = winner(decisions, table.minimum);
  const share = choices.find((c) => c.id === pool?.ticker);
  const mine = pool?.parts.find((part) => part.who === me)?.amount;
  const price = share && mine && (await latestPrice(share.id))?.price;
  if (pool && share && mine && price) {
    const held = lock({ talked, until: Date.now() + ANSWER_MS }).toString("base64url");
    yield { type: "verdict", verdict: { share, price, mine, total: pool.total, held } };
    return;
  }
  yield* finish(talked);
}

/** How long someone has to answer the verdict. */
const ANSWER_MS = 60 * 60_000;

/** Goes on after the person has said whether they are fine with what the table decided. */
export async function* answer(me: string, held: string, isIn: boolean): AsyncGenerator<Step> {
  const kept = unlock<{ talked: Talked; until: number }>(Buffer.from(held, "base64url"));
  if (!kept || kept.until < Date.now() || !kept.talked.seats.some((seat) => seat.who === me)) {
    yield { type: "nothing", reason: "This verdict is too old. Your tips are still in your account." };
    return;
  }
  const { talked } = kept;
  const [known] = await recall<MeetingView>("meeting", [talked.id]);
  if (known) {
    yield { type: "nothing", reason: "You have answered this one already." };
    return;
  }
  yield* finish({ ...talked, answer: { who: me, isIn } });
}

/** Buys what the table agreed on, if it did, and writes everything down. */
async function* finish({ id, street, table, at, seats, lines, choices, answer, ...rest }: Talked): AsyncGenerator<Step> {
  const agreed = winner(rest.decisions, table.minimum);
  // Someone who says no takes only their own money back. The share stays the same.
  const decisions = answer && !answer.isIn
    ? rest.decisions.map((d) => (d.who === answer.who ? { ...d, amounts: {}, why: "Said no to the verdict." } : d))
    : rest.decisions;
  const pool = winner(
    decisions.map((d) => ({ ...d, amounts: agreed ? { [agreed.ticker]: d.amounts[agreed.ticker] ?? 0 } : d.amounts })),
    table.minimum,
  );
  const share = choices.find((c) => c.id === pool?.ticker);
  const price = share && (await latestPrice(share.id))?.price;
  const outcome: Minutes["outcome"] =
    pool && share && price
      ? { share, price }
      : { nothing: whyNothing(decisions, table.minimum, choices, share) };
  const minutes = JSON.stringify({ id, at, seats, lines, decisions, answer, outcome } satisfies Minutes);

  let bought: Bought | null = null;
  let result = "nothing" in outcome ? outcome.nothing : "";
  if (pool && share && price) {
    yield { type: "buying", share };
    try {
      bought = await buy(id, minutes, share, pool.parts, table);
      yield { type: "bought", bought };
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      result = `The contract refused the purchase (${error.code}). All the money stayed where it was.`;
    }
  }
  if (!bought) yield { type: "nothing", reason: result };

  yield* tellEveryone(table, { lines, decisions }, bought, result, {
    id,
    street,
    at,
    minutes,
  });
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
    yield line ? { type: "said", line } : { type: "silent", who: brief.worker.address };
  }
  if (lines.length === 0) throw new Error("No agent could prepare");
}

async function prepareAndOpen(brief: Brief, table: Table): Promise<Line | null> {
  const { worker } = brief;
  // Samples have no private life to keep off the table.
  brief.mandate = worker.kind === "sample" ? worker.goals : (await attempt(prepare(worker))) || NO_MANDATE;
  return attempt(open(brief, table));
}

/** Goes around the table until everyone backs the same share or nobody moves any more. */
async function* talk(table: Table, lines: Line[]): AsyncGenerator<Step> {
  const count = table.briefs.length;
  /** What each agent backs, going by the last thing it said. */
  const latest = () => new Map(lines.map(({ who, backs }) => [who, backs?.id]));
  const stands = () => [...latest()].map(String).sort().join();
  const agreed = () => new Set(latest().values()).size === 1;
  for (let round = 0; round < ROUNDS; round++) {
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
      yield { type: "said", line };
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
      const decision = (await attempt(decide(brief, table, lines, choices))) ?? silent;
      const amounts = Object.entries(decision.amounts).map(
        ([id, dollars]) => [id, allowed(dollars, brief.canSpend)] as const,
      );
      return { ...decision, amounts: Object.fromEntries(amounts) };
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
    `The most anyone agreed on was ${showUsd(pool.total)} for ${name}, and the broker takes no order ` +
    `under ${showUsd(minimum)}. Everyone keeps their tips.`
  );
}

/** Every agent who is in signs the same deal, and the contract does the rest. */
async function buy(
  id: string,
  minutes: string,
  share: Share,
  parts: { who: string; amount: number }[],
  { briefs }: Table,
): Promise<Bought> {
  const { price, closedSince } = await quoteNow(share.id);
  const { hash } = await write(
    "agent",
    deployment.seabe,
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

type Record = { id: string; street: string; at: string; minutes: string };

async function* tellEveryone(
  table: Table,
  said: Pick<Minutes, "lines" | "decisions">,
  bought: Bought | null,
  nothing: string,
  { id, street, at, minutes }: Record,
): AsyncGenerator<Step> {
  const ledger = (await server.getLatestLedger()).sequence;
  const resultFor = ({ worker }: Brief) => {
    if (!bought) return nothing;
    const deal = `The table bought ${bought.share.name} for ${showUsd(bought.total)}.`;
    const part = bought.parts.find((p) => p.who === worker.address);
    return part
      ? `${deal} ${showUsd(part.amount)} of it is ${worker.name}’s, which is ${showShares(part.shares)} shares.`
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
      const isIn = bought?.parts.some((p) => p.who === worker.address);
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
        },
      };
    }),
  );
  await save(
    [...diaries, { kind: "meeting", about: id, value: { id, minutes, bought } }],
    [{ kind: "meetings", about: street, value: id }],
  );
  for (const { about } of diaries) yield { type: "told", who: about };
}
