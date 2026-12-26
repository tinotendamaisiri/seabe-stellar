import { z } from "zod";
import { whichAreAssistants } from "@/lib/assistants";
import { slowDown, tooMany } from "@/lib/limit";
import { getKey, getSession } from "@/lib/session";

export const maxDuration = 60;

const Body = z.object({
  apps: z.array(z.object({ app: z.string().max(80), id: z.string().regex(/^[\w.-]+$/).max(150) })).max(300),
});

/** Tells a phone or a browser which of its apps or sites are AI chats, where it should count tokens. */
export async function POST(request: Request) {
  const [key, session] = await Promise.all([getKey(), getSession()]);
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!(key ?? session) || !body.success) return Response.json({ error: "We can’t read this." }, { status: 400 });
  if (await tooMany("assistants", 20, 15)) return slowDown();
  return Response.json({ ids: await whichAreAssistants(body.data.apps) });
}
