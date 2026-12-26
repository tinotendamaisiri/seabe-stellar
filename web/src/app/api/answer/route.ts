import { z } from "zod";
import { handleAnswer, openPending } from "@/lib/agent";
import { isTicker } from "@/lib/companies";
import { slowDown, tooMany } from "@/lib/limit";
import { remember } from "@/lib/memory";
import { getSession, setSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";

export const maxDuration = 60;

const Body = z.object({ pending: z.string().max(4000), ticker: z.string().nullable() });

export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  const pending = body.success ? openPending(body.data.pending) : null;
  const ticker = body.success ? body.data.ticker : null;
  if (!session || !pending || pending.planId !== session.planId) {
    return Response.json({ error: "Please paste the message again." }, { status: 400 });
  }
  if (ticker !== null && !isTicker(ticker)) {
    return Response.json({ error: "The broker doesn't sell that company." }, { status: 400 });
  }
  if (await tooMany("answer", 20, 15)) return slowDown();
  // Remembered for this family only.
  await setSession({ ...session, memory: remember(session.memory, pending.payment.shop, ticker) });
  return streamSteps(handleAnswer(pending, ticker));
}
