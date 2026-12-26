import { z } from "zod";
import { arrive, openTransfer } from "@/lib/agent";
import { getKey, getSession } from "@/lib/session";
import { receipts, streamSteps } from "@/lib/stream";

export const maxDuration = 120;

const Body = z.object({ transfer: z.string().max(4000) });

/** The app asks every few seconds; an empty reply means "still on its way". */
export async function POST(request: Request) {
  const [key, session] = await Promise.all([getKey(), getSession()]);
  const body = Body.safeParse(await request.json().catch(() => null));
  const transfer = body.success ? openTransfer(body.data.transfer) : null;
  if (!transfer || transfer.planId !== (key ?? session)?.planId) {
    return Response.json({ error: "We don’t know this transfer." }, { status: 400 });
  }
  const steps = arrive(transfer);
  return streamSteps(key ? receipts(steps) : steps);
}
