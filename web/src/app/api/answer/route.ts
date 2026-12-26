import { z } from "zod";
import { handleChoice, handleHint, openPending } from "@/lib/agent";
import { slowDown, tooMany } from "@/lib/limit";
import { remember, shopKey } from "@/lib/memory";
import { getSession, setSession } from "@/lib/session";
import { shareById } from "@/lib/shelf";
import { streamSteps } from "@/lib/stream";

export const maxDuration = 120;

const Body = z.object({
  pending: z.string().max(4000),
  answer: z.union([
    z.object({ share: z.string().max(40).nullable() }),
    z.object({ hint: z.string().trim().min(2).max(80) }),
  ]),
});

export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  const pending = body.success ? openPending(body.data.pending) : null;
  if (!session || !body.success || !pending || pending.planId !== session.planId) {
    return Response.json({ error: "Please start this purchase again." }, { status: 400 });
  }
  if (await tooMany("answer", 20, 15)) return slowDown();
  const { answer } = body.data;
  if ("hint" in answer) return streamSteps(handleHint(pending, answer.hint));

  const share = answer.share === null ? null : await shareById(answer.share);
  if (answer.share !== null && !share) {
    return Response.json({ error: "No broker sells that share." }, { status: 400 });
  }
  // Remembered for this family only.
  const key = shopKey(pending.payment.shop, pending.payment.place);
  await setSession({ ...session, memory: remember(session.memory, key, share) });
  return streamSteps(handleChoice(pending, share));
}
