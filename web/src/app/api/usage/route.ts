import { z } from "zod";
import { handleUsage } from "@/lib/agent";
import { isSigned } from "@/lib/channel";
import { slowDown, tooMany } from "@/lib/limit";
import { PERSON_IDS } from "@/lib/people";
import { getSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";
import { isTodaySomewhere, isRecent, KINDS } from "@/lib/usage";
import { VoucherShape } from "@/lib/voucher";

export const maxDuration = 120;

const Body = z.object({
  person: z.enum(PERSON_IDS).optional(),
  /** The date where the person is. */
  today: z.iso.date().refine(isTodaySomewhere),
  usage: z.object({
    app: z.string().trim().min(1).max(80),
    storeId: z.string().regex(/^[\w.]+$/).max(150).optional(),
    models: z.array(z.string().max(80)).max(8).optional(),
    kind: z.enum(KINDS),
    units: z.number().int().min(1).max(1_000_000_000),
    date: z.iso.date(),
  }),
  /** What the computer has signed for these tokens, if it pays by the token. */
  paid: VoucherShape.optional(),
});

/** One app's use on one day, as a phone, a computer or an AI assistant counted it. */
export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!session) return Response.json({ error: "Set up a pot first." }, { status: 401 });
  if (!body.success || !isRecent(body.data.usage.date, body.data.today)) {
    return Response.json({ error: "We can’t read this usage." }, { status: 400 });
  }
  if (await tooMany("usage", 60, 15)) return slowDown();
  const { usage, paid } = body.data;
  if (paid && !(await isSigned(session.planId, paid))) {
    return Response.json({ error: "That payment isn’t signed." }, { status: 400 });
  }
  const person = session.person ?? body.data.person ?? "you";
  const minutesInADay = 24 * 60;
  const units = usage.kind === "SCREEN" ? Math.min(usage.units, minutesInADay) : usage.units;
  return streamSteps(
    handleUsage(session, person, { ...usage, units, source: session.device }, paid),
  );
}
