import { handleUsage, type Step } from "./agent";
import { collect, type Voucher } from "./channel";
import { explorerTx, write } from "./chain";
import { choiceKey, familyChoice, SKIP } from "./choice";
import { dayFingerprint, memberKey } from "./fingerprint";
import type { Clues, Investigation } from "./investigator";
import { lookUp } from "./lookup";
import { together } from "./minutes";
import type { Person } from "./people";
import type { Session } from "./session";

/**
 * Where a count comes from:
 * - computer: the exact numbers AI tools write down on a computer
 * - account: the chats in someone's AI account, whichever device they were on
 * - browser: AI chats open in a browser
 * - screen: AI chat apps on an Android phone
 */
export const SOURCES = ["computer", "account", "browser", "screen"] as const;
export type Source = (typeof SOURCES)[number];

export type Tool = Clues & { units: number };

/** Apps, sites or tools that lead to the same company. */
export type Company<T extends Clues> = {
  key: string;
  name: string;
  items: T[];
  /** Whether an investment can follow, or the family has to answer first. */
  status: "buys" | "asks" | "nothing";
};

const statusOf = async (session: Session, app: string, finding: Investigation) => {
  if (finding.share) return "buys";
  const choice = await familyChoice(session, app, finding);
  if (choice) return choice === SKIP ? "nothing" : "buys";
  return finding.partOwners.length > 0 || finding.verdict === "unsure" ? "asks" : "nothing";
};

/**
 * Finds who is behind each one and puts those of one company together. An app
 * and its website lead to the same company, so nobody has to list which belong
 * together.
 */
export async function byCompany<T extends Clues>(session: Session, items: T[]) {
  const found = new Map<string, Company<T>>();
  const findings = await Promise.all(items.map(lookUp));
  for (const [i, item] of items.entries()) {
    const finding = findings[i];
    const key = finding.share?.id ?? choiceKey(item.app, finding);
    const company = found.get(key);
    if (company) {
      company.items.push(item);
      continue;
    }
    const status = await statusOf(session, item.app, finding);
    found.set(key, { key, name: finding.owner ?? item.app, items: [item], status });
  }
  return [...found.values()];
}

/**
 * One person's day with one company, each token once. Tools on a computer keep
 * their own logs and are not in anyone's chat history, so they always add up.
 * The account already holds the chats that a browser or a phone's screen shows,
 * so of those two views the larger one counts.
 */
export function combine(reported: [string, bigint][]): number {
  const sum = (...sources: Source[]) =>
    reported
      .filter(([name]) => sources.some((source) => name.startsWith(`${source}_`)))
      .reduce((total, [, units]) => total + Number(units), 0);
  return sum("computer") + Math.max(sum("account"), sum("browser", "screen"));
}

type Day = { person: Person; date: string; source: Source; tools: Tool[]; paid?: Voucher };

/**
 * Takes in what one device counted on one day. The money that was signed for
 * goes into the pot, and `invest` turns the day's total from all devices into
 * shares. That happens once the day is over.
 */
export async function* handleTokens(
  session: Session,
  { person, date, source, tools, paid }: Day,
  invest: boolean,
): AsyncGenerator<Step> {
  if (paid) {
    const got = await collect(session.planId, paid);
    if (got) yield { type: "collected", dollars: got.dollars, url: explorerTx(got.hash) };
  }
  const member = memberKey(session.salt, person).publicKey();
  for (const { key, name, items } of await byCompany(session, tools)) {
    const units = items.reduce((sum, tool) => sum + tool.units, 0);
    const usage = { ...items[0], kind: "TOKENS", units, date, company: key } as const;
    // An account is the same one on every device, so it isn't added up.
    const from = source === "account" ? "account_1" : `${source}_${session.device ?? "0"}`;
    const { value } = await write<[string, bigint][]>("agent", "report_usage", {
      day: dayFingerprint(member, usage),
      source: from,
      units: BigInt(units),
    });
    const total = combine(value);
    yield { type: "counted", person, company: name, kind: "TOKENS", units: total, date };
    if (invest) yield* handleUsage(session, person, { ...usage, units: total });
  }
}

/** A phone, a computer or a browser's minutes with one app or website. */
export type Timed = Clues & { minutes: Uint8Array };

/**
 * Takes in when each app and website was in front on one device. Instagram in
 * an app, in a browser, on a phone or on a computer is the same company, and a
 * minute on two devices at once is still one minute.
 */
export async function* handleMinutes(
  session: Session,
  { person, date, apps }: { person: Person; date: string; apps: Timed[] },
  invest: boolean,
): AsyncGenerator<Step> {
  const member = memberKey(session.salt, person).publicKey();
  for (const { key, name, items } of await byCompany(session, apps)) {
    const { minutes: _, ...clues } = items[0];
    const usage = { ...clues, kind: "SCREEN", units: 0, date, company: key } as const;
    const { value } = await write<bigint>("agent", "report_minutes", {
      day: dayFingerprint(member, usage),
      minutes: together(items.map((item) => item.minutes)),
    });
    const units = Number(value);
    yield { type: "counted", person, company: name, kind: "SCREEN", units, date };
    if (invest) yield* handleUsage(session, person, { ...usage, units });
  }
}
