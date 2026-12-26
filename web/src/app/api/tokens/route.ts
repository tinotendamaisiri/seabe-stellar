import { z } from "zod";
import { isSigned } from "@/lib/channel";
import { slowDown, tooMany } from "@/lib/limit";
import { PERSON_IDS } from "@/lib/people";
import { getSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";
import { handleTokens, SOURCES } from "@/lib/tally";
import { ToolShape } from "@/lib/tool-shape";
import { isRecent, isTodaySomewhere } from "@/lib/usage";
import { VoucherShape } from "@/lib/voucher";

export const maxDuration = 120;

const Body = z.object({
  person: z.enum(PERSON_IDS).optional(),
  /** The date where the person is. */
  today: z.iso.date().refine(isTodaySomewhere),
  date: z.iso.date(),
  source: z.enum(SOURCES),
  /** Everything this device counted that day, because each report replaces the last. */
  tools: z.array(ToolShape).min(1).max(30),
  /** What the computer has signed for so far, if it pays by the token. */
  paid: VoucherShape.optional(),
  /** Buy the shares too. Devices ask for it the morning after. */
  invest: z.boolean(),
});

/** One device's AI tokens for one day. */
export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!session) return Response.json({ error: "Set up a pot first." }, { status: 401 });
  if (!body.success || !isRecent(body.data.date, body.data.today)) {
    return Response.json({ error: "We can’t read this usage." }, { status: 400 });
  }
  if (await tooMany("tokens", 60, 15)) return slowDown();
  const { invest, today: _, ...day } = body.data;
  if (day.paid && !(await isSigned(session.planId, day.paid))) {
    return Response.json({ error: "That payment isn’t signed." }, { status: 400 });
  }
  const person = session.person ?? day.person ?? "you";
  return streamSteps(handleTokens(session, { ...day, person }, invest));
}
