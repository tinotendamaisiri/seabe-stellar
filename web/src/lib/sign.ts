import { Operation } from "@stellar/stellar-sdk";
import deployment from "../deployment.json";
import { retrying, send, submit, toSign, write } from "./chain";
import { dayName, save } from "./locker";
import { toShares, usd } from "./money";
import { server } from "./network";
import { readCommas, readPlaces } from "./places";
import { readAbroad } from "./purse";
import { BadRequest } from "./errors";
import { agentKey, lock, unlock } from "./secrets";
import { latestPrice, type Price } from "./shelf";
import type { Abroad } from "./terms";
import type { Action, Person, ToSign } from "./types";
import { type Diary, openGroup, readDiaries, readWorkers, samplesOf, type Worker, workersOn } from "./workers";

/**
 * What only a worker can approve takes two steps: `prepare` works out the
 * contract call and returns what to sign, and `carryOut` sends it once the
 * worker's own device has signed. The draft in between is locked, so what is
 * sent is what was prepared.
 */
const STREET_SIZE = 24;

type Draft = {
  method: string;
  args: Record<string, unknown>;
  /** Set when it is for the contract that takes dollars from other chains. */
  abroad?: { worker: string; account?: Abroad };
  joined?: Worker[];
  isNewGroup?: boolean;
};

const contractOf = ({ abroad }: Draft) => (abroad ? deployment.abroad : deployment.seabe);

/** JSON has no bigints, and the contract has nothing but. */
const pack = (draft: Draft): string =>
  lock(
    JSON.stringify(draft, (_, v) => (typeof v === "bigint" ? { $: String(v) } : v)),
  ).toString("base64url");
function unpack(sealed: string): Draft | null {
  const text = unlock<string>(Buffer.from(sealed, "base64url"));
  return text && JSON.parse(text, (_, v) => (typeof v?.$ === "string" ? BigInt(v.$) : v));
}

const person = (worker: string, { dailyMax, keep }: { dailyMax: number; keep: number }) => ({
  worker,
  limits: { agent: agentKey(worker).publicKey(), daily_max: usd(dailyMax), keep: usd(keep) },
});

/** About 90 days, at five seconds a ledger. */
const PERMISSION_LEDGERS = 90 * 17_280;

const setLimits = async (people: ReturnType<typeof person>[]): Promise<Draft> => {
  const { sequence } = await server.getLatestLedger();
  return { method: "set_limits", args: { people, until: sequence + PERMISSION_LEDGERS } };
};

async function plan(action: Action): Promise<Draft> {
  switch (action.kind) {
    case "limits":
      return setLimits([person(action.address, action)]);
    case "abroad": {
      const [known] = await readWorkers([action.address]);
      if (!known) throw new BadRequest("Nobody works here under that address.", 404);
      return { ...(await setLimits([person(action.address, action)])), abroad: { worker: action.address, account: action.abroad } };
    }
    case "sell": {
      const { address, ticker, shares, isAbroad } = action;
      await quoteNow(ticker, isAbroad ? deployment.abroad : deployment.seabe);
      return {
        method: "sell",
        args: { worker: address, ticker, shares: toShares(shares) },
        ...(isAbroad && { abroad: { worker: address } }),
      };
    }
    case "join": {
      const { people, samplesFor } = action;
      if (samplesFor) return planSamples(samplesFor, people);
      if (!action.street && people.some(({ rules }) => !rules)) {
        throw new BadRequest("Set the rules for your agent first.");
      }
      const group = action.street ? null : await openGroup();
      const street = group?.street ?? action.street!;
      const present = await workersOn(street);
      if (present.length + people.length > STREET_SIZE) {
        throw new BadRequest(`A test street has room for ${STREET_SIZE} people.`);
      }
      const known = present.map(({ place }) => place);
      const [readings] = await Promise.all([
        readPlaces(people.map((p) => p.where), known),
        openAccounts(people.map((p) => p.address)),
      ]);
      const joined = people.map(({ address, name, work, where, goals, reach, clockOut, zone, rules }, i) => ({
        ...readings[i],
        ...{ address, street, name, work, goals, reach },
        ...(group && { kind: "own" as const, rules }),
        ...(clockOut && { shifts: [{ work, where, clockOut }], zone }),
      }));
      const limits = await setLimits(people.map((p) => person(p.address, p)));
      return { ...limits, joined, isNewGroup: group?.isNew };
    }
  }
}

/** Sample workers work wherever the person they are for does, so that their agents may meet. */
async function planSamples(owner: string, people: (Person & { address: string })[]): Promise<Draft> {
  const [me] = await readWorkers([owner]);
  if (!me) throw new BadRequest("Nobody works here under that address.", 404);
  const street = samplesOf(owner);
  if ((await workersOn(street)).length + people.length > STREET_SIZE) {
    throw new BadRequest("Nobody else can join your agent today. Try again tomorrow.");
  }
  await openAccounts(people.map((p) => p.address));
  const { currency } = me;
  const near = me.reach === "city" ? { ...me.place, spot: "", block: "" } : me.place;
  const joined = people.map(({ address, name, work, goals, where }) => ({
    ...{ address, street, name, work, goals, currency },
    place: me.reach === "world" ? readCommas(where).place : near,
    reach: "world" as const,
    kind: "sample" as const,
  }));
  return { ...(await setLimits(people.map((p) => person(p.address, p)))), joined };
}

export async function prepare(action: Action): Promise<ToSign> {
  const draft = await plan(action);
  return { draft: pack(draft), ...(await toSign(contractOf(draft), draft.method, draft.args)) };
}

export async function carryOut(sealed: string, entries: string[]): Promise<string> {
  const draft = unpack(sealed);
  if (!draft) throw new Error("This draft isn't one of ours");
  const { hash } = await submit(contractOf(draft), draft.method, draft.args, entries);
  if (draft.abroad?.account) {
    const [worker] = await readWorkers([draft.abroad.worker]);
    await save([{ kind: "worker", about: worker.address, value: { ...worker, abroad: draft.abroad.account } }]);
  }
  if (draft.joined) await remember(draft.joined, draft.isNewGroup);
  if (draft.method === "sell" && draft.abroad) await keepProceeds(draft.abroad.worker);
  return hash;
}

/** What someone gets for shares is theirs to keep, and no tip for the next meeting. */
async function keepProceeds(address: string) {
  const [worker] = await readWorkers([address]);
  const diary = (await readDiaries([worker])).get(address)!;
  await save([{ kind: "diary", about: address, value: { ...diary, kept: (await readAbroad(worker)).total } }]);
}

async function remember(joined: Worker[], isNewGroup = false) {
  const [{ street, kind }] = joined;
  const since = (await server.getLatestLedger()).sequence;
  const diary: Diary = { since, notes: [], messages: [] };
  await save(
    joined.flatMap((worker) => [
      { kind: "worker" as const, about: worker.address, value: worker },
      { kind: "diary" as const, about: worker.address, value: diary },
    ]),
    [
      ...joined.map(({ street, address }) => ({
        kind: "street" as const,
        about: street,
        value: address,
      })),
      // Samples only keep someone company, so the evening clock leaves them alone.
      ...(kind === "sample" ? [] : [{ kind: "streets" as const, about: dayName(0), value: street }]),
      ...(isNewGroup ? [{ kind: "streets" as const, about: "groups", value: street }] : []),
    ],
  );
}

/** Gives each worker and their agent an account on Stellar, all in one go. */
const openAccounts = (workers: string[]) =>
  retrying(async () => {
    const missing: string[] = [];
    for (const address of workers.flatMap((w) => [w, agentKey(w).publicKey()])) {
      const exists = await server.getAccount(address).then(
        () => true,
        () => false,
      );
      if (!exists) missing.push(address);
    }
    if (missing.length === 0) return;
    const open = (destination: string) => (source: string) =>
      Operation.createAccount({ destination, startingBalance: "2", source });
    await send("sponsor", missing.map(open));
  });

/** Has the broker report the latest price to the contract, and returns it. */
export async function quoteNow(ticker: string, contract = deployment.seabe): Promise<Price> {
  const latest = await latestPrice(ticker);
  if (!latest) throw new Error(`The broker has no price for ${ticker} right now`);
  await write("broker", contract, "set_price", { ticker, price: usd(latest.price) });
  return latest;
}
