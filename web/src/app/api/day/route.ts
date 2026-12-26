import { z } from "zod";
import { slowDown, tooMany } from "@/lib/limit";
import { PERSON_IDS } from "@/lib/people";
import { getSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";
import { closeDay, readDay } from "@/lib/tally";
import { isRecent, isTodaySomewhere } from "@/lib/usage";

export const maxDuration = 300;

const Query = z.object({ person: z.enum(PERSON_IDS), date: z.iso.date() });

/** One person's day so far, with all their devices added together. */
export async function GET(request: Request) {
  const session = await getSession();
  const query = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!session || !query.success) return Response.json({ error: "Set up a pot first." }, { status: 400 });
  const person = session.person ?? query.data.person;
  const totals = await readDay(session, person, query.data.date);
  return Response.json({
    totals: totals.map(({ names, usage: { kind, units }, counted }) => ({ name: names.join(", "), kind, units, counted })),
  });
}

/** Closes a finished day: the agent turns it into shares. */
export async function POST(request: Request) {
  const session = await getSession();
  const body = Query.extend({ today: z.iso.date().refine(isTodaySomewhere) }).safeParse(
    await request.json().catch(() => null),
  );
  if (!session) return Response.json({ error: "Set up a pot first." }, { status: 401 });
  if (!body.success || !isRecent(body.data.date, body.data.today) || body.data.date === body.data.today) {
    return Response.json({ error: "This day isn’t over yet." }, { status: 400 });
  }
  if (await tooMany("day", 30, 15)) return slowDown();
  return streamSteps(closeDay(session, session.person ?? body.data.person, body.data.date));
}
