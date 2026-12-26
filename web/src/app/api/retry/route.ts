import { z } from "zod";
import { handleWaiting, openWaiting } from "@/lib/agent";
import { slowDown, tooMany } from "@/lib/limit";
import { getSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";

export const maxDuration = 120;

const Body = z.object({ order: z.string().max(4000) });

/** Tries a purchase again that was waiting for its market to open. */
export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  const waiting = body.success ? openWaiting(body.data.order) : null;
  if (!session || waiting?.leg !== "wait" || waiting.order.planId !== session.planId) {
    return Response.json({ error: "We don’t know this purchase." }, { status: 400 });
  }
  if (await tooMany("retry", 60, 15)) return slowDown();
  return streamSteps(handleWaiting(waiting));
}
