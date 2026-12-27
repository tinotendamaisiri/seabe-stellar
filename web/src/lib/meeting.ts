import deployment from "../deployment.json";
import { type Brief, decide, open, report, speak, type Table } from "./agent";
import { explorerTx } from "./explorer";
import { Refusal, write } from "./chain";
import { recallList, save } from "./locker";
import { fromShares, showShares, showUsd, usd, SHARE_UNIT } from "./money";
import { server } from "./network";
import { dollarRates } from "./rates";
import { agentKey, fingerprint } from "./secrets";
import { latestPrice } from "./shelf";
import { quoteNow } from "./sign";
import { seat } from "./tables";
import { allowed, winner } from "./tally";
import type { Bought, Decision, Line, Minutes, Seat, Share, Step } from "./types";
import { leftToday, minimumOrder, newTips, readDiaries, readHoldings, workersOn } from "./workers";

/** Turns each agent gets after the opening, unless everyone agrees sooner. */
const ROUNDS = 3;
/** The price may rise this much while the deal is being signed. */
const MAX_RISE = 1.01;

/**
 * Ends the day on one street. Agents whose people were tipped are seated with
 * the others their people allow, and every table holds its own meeting.
 */
export async function* endDay(street: string): AsyncGenerator<Step> {
  const [workers, held, minimum, rates] = await Promise.all([
    workersOn(street),
    recallList<string>("meetings", street),
    minimumOrder(),
    dollarRates(),
  ]);
  const diaries = await readDiaries(workers);
  const tips = await newTips(diaries);
  const guests = await Promise.all(
    workers
      .filter(({ address }) => tips.get(address)!.dollars > 0)
      .map(async (worker) => {
        const { address, place, reach } = worker;
        const [left, holdings] = await Promise.all([leftToday(address), readHoldings(address)]);
        const earned = tips.get(address)!;
        const canSpend = allowed(earned.dollars, left);
        const brief = { worker, diary: diaries.get(address)!, tips: earned, canSpend, holdings };
        return { place, reach, brief };
      }),
  );

  const tables = seat(guests.filter(({ brief }) => brief.canSpend > 0));
  const absent = [
    ...guests.filter(({ brief }) => brief.canSpend === 0).map((g) => ({ ...g, why: "limits" as const })),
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
    yield* meet(id, street, { briefs, minimum, rates });
  }
  if (guests.length === 0) {
    yield { type: "nothing", reason: "Nobody has new tips, so there is nothing to talk about." };
  }
}

async function* meet(id: string, street: string, table: Table): AsyncGenerator<Step> {
  const seats: Seat[] = table.briefs.map(({ worker: { address, name, work, place }, canSpend }) => ({
    who: address,
    ...{ name, work, place, canSpend },
  }));
  yield { type: "seated", meeting: id, seats, minimum: table.minimum };

  const lines: Line[] = [];
  yield* openings(table, lines);
  yield* talk(table, lines);

  yield { type: "deciding" };
  const choices = [...new Map(lines.flatMap(({ backs }) => (backs ? [[backs.id, backs]] : []))).values()];
  const decisions = choices.length > 0 ? await collect(table, lines, choices) : [];
  yield { type: "decided", decisions };

  const at = new Date().toISOString();
  const pool = winner(decisions, table.minimum);
  const share = choices.find((c) => c.id === pool?.ticker);
  const price = share && (await latestPrice(share.id));
  const outcome: Minutes["outcome"] =
    pool && share && price
      ? { share, price }
      : { nothing: whyNothing(decisions, table.minimum, choices, share) };
  const minutes = JSON.stringify({ id, at, seats, lines, decisions, outcome } satisfies Minutes);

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

/** Everyone prepares at the same time and hears the others only afterwards. */
async function* openings(table: Table, lines: Line[]): AsyncGenerator<Step> {
  for (const { worker } of table.briefs) yield { type: "speaking", who: worker.address };
  const opened = await Promise.all(table.briefs.map((brief) => open(brief, table)));
  for (const line of opened) {
    lines.push(line);
    yield { type: "said", line };
  }
}

/** Goes around the table until everyone backs the same share or nobody moves any more. */
async function* talk(table: Table, lines: Line[]): AsyncGenerator<Step> {
  const count = table.briefs.length;
  const stands = () => lines.slice(-count).map((l) => `${l.who} ${l.backs?.id}`).sort().join();
  const agreed = () => new Set(lines.slice(-count).map((l) => l.backs?.id)).size === 1;
  for (let round = 0; round < ROUNDS; round++) {
    const before = stands();
    for (let turn = 0; turn < count; turn++) {
      // Someone else starts each round, so that nobody always has the last word.
      const brief = table.briefs[(round + turn) % count];
      yield { type: "speaking", who: brief.worker.address };
      const line = await speak(brief, table, lines);
      lines.push(line);
      yield { type: "said", line };
    }
    if (agreed() || stands() === before) return;
  }
}

async function collect(table: Table, lines: Line[], choices: Share[]): Promise<Decision[]> {
  return Promise.all(
    table.briefs.map(async (brief) => {
      const decision = await decide(brief, table, lines, choices);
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
  const price = await quoteNow(share.id);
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
    const deal = `Together they bought ${bought.share.name} for ${showUsd(bought.total)}.`;
    const part = bought.parts.find((p) => p.who === worker.address);
    return part
      ? `${deal} ${worker.name} put in ${showUsd(part.amount)} and owns ${showShares(part.shares)} shares of it.`
      : `${deal} You kept ${worker.name}'s money out, so all their tips stay in their account.`;
  };
  const diaries = await Promise.all(
    table.briefs.map(async (brief) => {
      const { worker, diary } = brief;
      const result = resultFor(brief);
      // The money has moved by now, so a hiccup of the AI must not lose the record.
      const { message, note } = await report(brief, table, said, result).catch(() => ({
        message: result,
        note: result,
      }));
      const isIn = bought?.parts.some((p) => p.who === worker.address);
      return {
        kind: "diary" as const,
        about: worker.address,
        value: {
          // Tips that nobody put to work wait for the next meeting.
          since: isIn ? ledger : diary.since,
          notes: [...diary.notes, note].slice(-10),
          messages: [...diary.messages, { meeting: id, at, text: message }].slice(-20),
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
