import { creditLeft } from "./ai";
import { BadRequest } from "./errors";
import { isOurs } from "./requests";
import { dayName, recallList, save } from "./locker";

/**
 * How often anyone can do what costs AI time, each day in UTC. It is counted by
 * the server and kept with everything else, so a new page, a new account or
 * another server doesn't start it afresh.
 */
const LIMITS = {
  "clock-out": { account: 6, visitor: 15, site: 100 },
  account: { visitor: 20, site: 200 },
  company: { visitor: 40, site: 400 },
  job: { account: 10, visitor: 30, site: 300 },
} as const;
type Kind = keyof typeof LIMITS;

/** Dollars of AI that all visitors together can use in a day. */
const DAILY_DOLLARS = 1;
/** A clock-out that began this recently is still going on. */
const RUNNING_MS = 150_000;

type Use = { at: number; left: number | null };

const COMES_BACK = "Please come back tomorrow.";
const REASONS: Record<"account" | "visitor" | "site", Record<Kind, string>> = {
  account: {
    "clock-out": "Your agent has had enough meetings for today.",
    account: "",
    company: "",
    job: "You have changed your jobs many times today.",
  },
  visitor: {
    "clock-out": "There were many clock-outs from your connection today.",
    account: "Many accounts were opened from your connection today.",
    company: "There were many clock-outs from your connection today.",
    job: "There were many changes from your connection today.",
  },
  site: {
    "clock-out": "Seabe’s agents have used up their AI time for today.",
    account: "Seabe has opened all the accounts it can today.",
    company: "Seabe’s agents have used up their AI time for today.",
    job: "Seabe has made all the changes it can today.",
  },
};

/** Why this can't go on, or null if it can. `uses` are the earlier ones today, oldest first. */
export function refusal(kind: Kind, uses: { account: Use[]; visitor: Use[]; site: Use[] }, now: Use): string | null {
  const limits: { account?: number; visitor: number; site: number } = LIMITS[kind];
  const last = uses.account.at(-1);
  if (kind === "clock-out" && last && now.at - last.at < RUNNING_MS) {
    return "Your agent is still at the table. Give it a moment.";
  }
  for (const who of ["account", "visitor", "site"] as const) {
    if (uses[who].length >= (limits[who] ?? Infinity)) return `${REASONS[who][kind]} ${COMES_BACK}`;
  }
  const first = uses.site.find(({ left }) => left !== null)?.left ?? now.left;
  const spent = first !== null && now.left !== null ? first - now.left : 0;
  return spent >= DAILY_DOLLARS || now.left === 0 ? `${REASONS.site[kind]} ${COMES_BACK}` : null;
}

/** Counts this one, or refuses it if there were too many today. */
export async function count(request: Request, kind: Kind, account?: string): Promise<void> {
  // Our own test runs must not use up what visitors have.
  if (isOurs(request)) return;
  const day = `${dayName(0)}:${kind}`;
  // Vercel sets this itself, so a visitor can't make it up.
  const visitor = request.headers.get("x-real-ip") ?? "here";
  const names = {
    account: account && `${day}:account:${account}`,
    visitor: `${day}:visitor:${visitor}`,
    site: `${day}:site`,
  };
  const earlier = (name?: string) => (name ? recallList<Use>("uses", name) : []);
  const [mine, theirs, all, left] = await Promise.all([
    earlier(names.account),
    earlier(names.visitor),
    earlier(names.site),
    creditLeft(),
  ]);
  const use: Use = { at: Date.now(), left };
  const reason = refusal(kind, { account: mine, visitor: theirs, site: all }, use);
  if (reason) throw new BadRequest(reason, 429);
  await save(
    [],
    Object.values(names).flatMap((about) => (about ? [{ kind: "uses" as const, about, value: use }] : [])),
  );
}
