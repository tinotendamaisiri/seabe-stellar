import { randomBytes } from "node:crypto";
import { z } from "zod";
import { PERSON_IDS } from "@/lib/people";
import { getSession, makePass, openPass, setSession } from "@/lib/session";

const Body = z.object({ person: z.enum(PERSON_IDS) });

/** A pass that lets another device, or an AI assistant, count for one person. */
export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!session || !body.success) return Response.json({ error: "Set up a pot first." }, { status: 400 });
  const person = session.person ?? body.data.person;
  return Response.json({ pass: makePass(session, person, randomBytes(6).toString("hex")) });
}

/** Turns this browser into that person's own, from a link the family shared. */
export async function PUT(request: Request) {
  const body = z.object({ pass: z.string().max(1000) }).safeParse(await request.json().catch(() => null));
  const session = body.success ? openPass(body.data.pass) : null;
  if (!session) return Response.json({ error: "This link doesn’t work." }, { status: 400 });
  await setSession(session);
  return Response.json({ person: session.person });
}
