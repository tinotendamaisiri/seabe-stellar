import { z } from "zod";
import { ContractRefusal, explorerTx, write } from "@/lib/chain";
import { readFamily } from "@/lib/family";
import { slowDown, tooMany } from "@/lib/limit";
import { getSession } from "@/lib/session";

export const maxDuration = 60;

const Body = z.object({ action: z.enum(["pause", "resume", "withdraw"]) });

/** The sponsor's own buttons. */
export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!session || !body.success) {
    return Response.json({ error: "Set a rule first." }, { status: 400 });
  }
  if (await tooMany("control", 20, 15)) return slowDown();
  const { action } = body.data;
  const id = session.planId;
  try {
    const { hash } =
      action === "withdraw"
        ? await write("sponsor", "withdraw", { id })
        : await write("sponsor", "set_paused", { id, paused: action === "pause" });
    return Response.json({ family: await readFamily(session), url: explorerTx(hash) });
  } catch (error) {
    if (!(error instanceof ContractRefusal)) throw error;
    return Response.json({ error: "There's nothing left to take back." }, { status: 409 });
  }
}
