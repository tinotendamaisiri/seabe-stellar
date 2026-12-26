import { z } from "zod";
import { SeenShape } from "@/lib/app-shape";
import { isSigned } from "@/lib/channel";
import { slowDown, tooMany } from "@/lib/limit";
import { PERSON_IDS } from "@/lib/people";
import { getKey, getSession } from "@/lib/session";
import { receipts, streamSteps } from "@/lib/stream";
import { closeDay, handleReport, SOURCES } from "@/lib/tally";
import { isRecent, isTodaySomewhere } from "@/lib/usage";
import { VoucherShape } from "@/lib/voucher";

export const maxDuration = 300;

const Body = z.object({
  /** Whose use it is. A device's pass already says so. */
  person: z.enum(PERSON_IDS).optional(),
  /** The date where the person is. */
  today: z.iso.date().refine(isTodaySomewhere),
  /** The day this is about. */
  date: z.iso.date(),
  source: z.enum(SOURCES),
  apps: z.array(SeenShape).min(1).max(30),
  /** What a computer has signed for so far, if it pays by the token. */
  paid: VoucherShape.optional(),
  /** The day is over, so turn all of it into shares. */
  close: z.boolean().default(false),
});

/**
 * The one door that every phone, computer, browser and assistant reports
 * through. It only goes one way: a key gets a receipt back, and nothing about
 * the family. See docs/reporting.md.
 */
export async function POST(request: Request) {
  const [key, session] = await Promise.all([getKey(), getSession()]);
  const from = key ?? session;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!from) return Response.json({ error: "This key doesn’t work." }, { status: 401 });
  if (!body.success || !isRecent(body.data.date, body.data.today)) {
    return Response.json({ error: "We can’t read this report." }, { status: 400 });
  }
  if (await tooMany("report", 60, 15)) return slowDown();
  const { today, close, ...report } = body.data;
  if (close && report.date === today) {
    return Response.json({ error: "This day isn’t over yet." }, { status: 400 });
  }
  if (report.paid && !(await isSigned(from.planId, report.paid))) {
    return Response.json({ error: "That payment isn’t signed." }, { status: 400 });
  }
  const person = from.person ?? report.person ?? "you";
  async function* steps() {
    yield* handleReport(from!, { ...report, person });
    if (close) yield* closeDay(from!, person, report.date);
  }
  return streamSteps(key ? receipts(steps()) : steps());
}
