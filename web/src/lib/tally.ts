import { handleUsage, type Step } from "./agent";
import { collect, type Voucher } from "./channel";
import { explorerTx, read, write } from "./chain";
import { choiceKey } from "./choice";
import { dayFingerprint, memberKey } from "./fingerprint";
import type { Clues, Investigation } from "./investigator";
import { connectedBy, type Key } from "./keys";
import { lookUp } from "./lookup";
import { together } from "./minutes";
import { makeNote, readNote } from "./notes";
import type { Person } from "./people";
import type { Session } from "./session";
import { type Kind, KINDS, type Usage } from "./usage";

/**
 * Where a report comes from:
 * - computer: a computer's own records, with the exact tokens AI tools wrote down
 * - phone: a phone's screen time, and the AI chats on its screen
 * - browser: the tab in front, and the AI chats in it
 * - account: the chats in someone's AI account, whichever device they were on
 * - assistant: an AI assistant that counts the chat it is in
 */
export const SOURCES = ["computer", "phone", "browser", "account", "assistant"] as const;
export type Source = (typeof SOURCES)[number];

/** An app, a website or an AI tool, and how much one device saw of it in a day. */
export type Seen = Clues & {
  /** When it was in front, one bit for each minute of the day. */
  minutes?: Uint8Array;
  tokens?: number;
};

/** Apps, sites or tools that lead to the same company. */
export type Company<T> = {
  key: string;
  name: string;
  items: (T & { role: Investigation["role"]; name: string })[];
  finding: Investigation;
};

/**
 * Finds who is behind each one and puts those of one company together. An app
 * and its website lead to the same company, so nobody has to list which belong
 * together.
 */
export async function byCompany<T extends Clues>(items: T[]) {
  const found = new Map<string, Company<T>>();
  const findings = await Promise.all(items.map(lookUp));
  for (const [i, item] of items.entries()) {
    const finding = findings[i];
    const key = finding.share?.id ?? choiceKey(item.app, finding);
    const company = found.get(key);
    const known = { ...item, role: finding.role, name: finding.app };
    if (company) company.items.push(known);
    else found.set(key, { key, name: finding.owner ?? item.app, items: [known], finding });
  }
  return [...found.values()];
}

/**
 * One person's day with one company, each token once. Tools on a computer keep
 * their own logs and are not in anyone's chat history, so they always add up.
 * Everything else can be a view of the same chats: the account holds them all,
 * the screens show some, and an assistant counts the one it is in. So of those
 * views the largest one counts.
 */
export function combine(reported: [string, bigint][]): number {
  const sum = (...sources: Source[]) =>
    reported
      .filter(([name]) => sources.some((source) => name.startsWith(`${source}_`)))
      .reduce((total, [, units]) => total + Number(units), 0);
  return sum("computer") + Math.max(sum("account"), sum("browser", "phone"), sum("assistant"));
}

export type Report = {
  person: Person;
  date: string;
  source: Source;
  apps: Seen[];
  paid?: Voucher;
};

/**
 * Takes in what one device saw on one day, and adds it to what the others saw.
 * Instagram in an app, in a browser, on a phone or on a computer is the same
 * company, and a minute on two devices at once is still one minute. Money that
 * was signed for goes into the pot.
 */
export async function* handleReport(
  { planId, salt, device = OWNER }: Session,
  { person, date, source, apps, paid }: Report,
): AsyncGenerator<Step> {
  if (paid) {
    const got = await collect(planId, paid);
    if (got) yield { type: "collected", dollars: got.dollars, url: explorerTx(got.hash) };
  }
  const member = memberKey(salt, person).publicKey();
  const companies = (await byCompany(apps))
    // A browser's time belongs to the websites in it, which the add-on reports.
    .map((company) => ({ ...company, items: company.items.filter(({ role, tokens }) => role === "app" || tokens) }))
    .filter(({ items }) => items.length > 0);
  const minutes = [];
  const tokens = [];
  const day: Day = (await readNote<Day>(member, noteAbout(date, device))) ?? {};
  for (const { key, items } of companies) {
    const { app, storeId, models } = items[0];
    // The same service can go by several names on several devices.
    const names = [...(day[key]?.names ?? []), ...items.map((item) => item.name)];
    day[key] = { names: [...new Set(names)], app, storeId, models };
    // Someone who prompts an app is paid for by its tokens, not its minutes too.
    const seen = items.flatMap((item) => (item.tokens ? [] : (item.minutes ?? [])));
    if (seen.length > 0) {
      minutes.push({ day: fingerprint(member, date, key, "SCREEN"), seen: together(seen) });
    }
    const units = items.reduce((sum, item) => sum + (item.tokens ?? 0), 0);
    if (units > 0) tokens.push({ day: fingerprint(member, date, key, "TOKENS"), units: BigInt(units) });
  }
  // An account is the same one on every device, so it isn't added up.
  const from = source === "account" ? "account_1" : `${source}_${device}`;
  const note = makeNote(member, noteAbout(date, device), day);
  await write("agent", "report", { source: from, minutes, tokens, note });
  yield { type: "counted", person, apps: companies.flatMap(({ items }) => items.map(({ name }) => name)), date };
}

/** Adds one chat to what an assistant counted before, because it only knows the chat it is in. */
export async function countChat(key: Key, date: string, tokens: number) {
  const chat = { app: "Claude" };
  const [company] = await byCompany([chat]);
  const day = fingerprint(memberKey(key.salt, key.person).publicKey(), date, company.key, "TOKENS");
  const reported = new Map(await read<[string, bigint][]>("get_reported", { day }));
  const before = Number(reported.get(`assistant_${key.device}`) ?? 0n);
  const apps = [{ ...chat, tokens: before + tokens }];
  for await (const _ of handleReport(key, { person: key.person, date, source: "assistant", apps }));
}

/** The browser that set up the pot has no key of its own. */
const OWNER = "0";
/** What one device saw on one day, by company. How much is in the contract. */
type Day = Record<string, Clues & { names: string[] }>;

const noteAbout = (date: string, device: string) => `day:${date}:${device}`;
const fingerprint = (member: string, date: string, company: string, kind: Kind) =>
  dayFingerprint(member, { app: "", units: 0, kind, date, company });

/** One company in someone's day, with every device added together. */
export type Total = { names: string[]; usage: Usage; /** Paid for already. */ counted: number };

export async function readDay(session: Session, person: Person, date: string): Promise<Total[]> {
  const member = memberKey(session.salt, person).publicKey();
  const connected = await connectedBy({ salt: session.salt, person });
  const days = await Promise.all(
    [OWNER, ...connected.map(({ device }) => device)].map((device) =>
      readNote<Day>(member, noteAbout(date, device)),
    ),
  );
  const companies: Day = {};
  for (const [company, seen] of days.flatMap((day) => Object.entries(day ?? {}))) {
    const names = [...(companies[company]?.names ?? []), ...seen.names];
    companies[company] = { ...seen, names: [...new Set(names)] };
  }
  const totals = await Promise.all(
    Object.entries(companies).flatMap(([company, { names, ...clues }]) =>
      KINDS.map(async (kind) => {
        const day = fingerprint(member, date, company, kind);
        const [units, counted] = await Promise.all([
          kind === "SCREEN"
            ? read<number>("get_minutes", { day })
            : read<[string, bigint][]>("get_reported", { day }).then(combine),
          read<bigint>("get_counted", { day }),
        ]);
        return { names, usage: { ...clues, kind, units, date, company }, counted: Number(counted) };
      }),
    ),
  );
  return totals
    .filter(({ usage }) => usage.units > 0)
    .sort((a, b) => b.usage.units - a.usage.units);
}

/** Turns everything a person's devices saw on a finished day into shares. */
export async function* closeDay(
  session: Session,
  person: Person,
  date: string,
): AsyncGenerator<Step> {
  for (const { usage, counted } of await readDay(session, person, date)) {
    if (usage.units > counted) yield* handleUsage(session, person, usage);
  }
}
