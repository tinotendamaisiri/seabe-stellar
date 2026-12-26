import { z } from "zod";
import { connect, connectedBy, KEY_KINDS, openKey, switchOff } from "@/lib/keys";
import { slowDown, tooMany } from "@/lib/limit";
import { PERSON_IDS } from "@/lib/people";
import { getSession, setSession } from "@/lib/session";

export const maxDuration = 60;

const Who = z.enum(PERSON_IDS);
const refuse = (error: string, status = 400) => Response.json({ error }, { status });

/** What one person has connected. */
export async function GET(request: Request) {
  const session = await getSession();
  const who = Who.safeParse(new URL(request.url).searchParams.get("person"));
  if (!session || !who.success) return refuse("Set up a pot first.");
  const person = session.person ?? who.data;
  return Response.json({ connected: await connectedBy({ salt: session.salt, person }) });
}

/** Makes a key for one more device, browser, assistant or site. */
export async function POST(request: Request) {
  const session = await getSession();
  const body = z
    .object({ person: Who, kind: z.enum(KEY_KINDS), name: z.string().trim().min(1).max(40) })
    .safeParse(await request.json().catch(() => null));
  if (!session || !body.success) return refuse("Set up a pot first.");
  if (await tooMany("keys", 20, 15)) return slowDown();
  const { kind, name } = body.data;
  const person = session.person ?? body.data.person;
  return Response.json({ key: await connect({ ...session, person }, kind, name) });
}

/** Signs in this browser as that person, from a link the family shared. */
export async function PUT(request: Request) {
  const body = z.object({ key: z.string().max(1000) }).safeParse(await request.json().catch(() => null));
  const key = body.success ? await openKey(body.data.key) : null;
  if (key?.kind !== "member") return refuse("This link doesn’t work.");
  const { planId, salt, person, device } = key;
  await setSession({ planId, salt, person, device });
  return Response.json({ person });
}

/** Switches a key off for good. */
export async function DELETE(request: Request) {
  const session = await getSession();
  const body = z
    .object({ person: Who, device: z.string().max(40) })
    .safeParse(await request.json().catch(() => null));
  if (!session || !body.success) return refuse("Set up a pot first.");
  const person = session.person ?? body.data.person;
  return Response.json({ connected: await switchOff({ salt: session.salt, person }, body.data.device) });
}
