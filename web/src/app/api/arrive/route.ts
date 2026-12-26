import { z } from "zod";
import { arrive, openTransfer } from "@/lib/agent";
import { getSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";

export const maxDuration = 120;

const Body = z.object({ transfer: z.string().max(4000) });

/** The app asks every few seconds; an empty reply means "still on its way". */
export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  const transfer = body.success ? openTransfer(body.data.transfer) : null;
  if (!session || !transfer || transfer.planId !== session.planId) {
    return Response.json({ error: "We don’t know this transfer." }, { status: 400 });
  }
  return streamSteps(arrive(transfer));
}
