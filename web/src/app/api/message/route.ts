import { z } from "zod";
import { handleMessage } from "@/lib/agent";
import { slowDown, tooMany } from "@/lib/limit";
import { getSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";

export const maxDuration = 120;

const Body = z.object({ text: z.string().trim().min(1).max(1000) });

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Set a rule first." }, { status: 401 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json({ error: "Paste one message, up to 1,000 characters." }, { status: 400 });
  }
  if (await tooMany("message", 20, 15)) return slowDown();
  return streamSteps(handleMessage(session.planId, body.data.text, session.memory));
}
