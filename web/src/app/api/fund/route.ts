import { fund } from "@/lib/agent";
import { slowDown, tooMany } from "@/lib/limit";
import { getOwner } from "@/lib/session";
import { streamSteps } from "@/lib/stream";

export const maxDuration = 60;

const DOLLARS = 0.5;

/** Starts a transfer from the sponsor's wallet on the other blockchain. */
export async function POST() {
  const session = await getOwner();
  if (!session) return Response.json({ error: "Set up a pot first." }, { status: 400 });
  if (await tooMany("fund", 6, 60)) return slowDown();
  return streamSteps(fund(session.planId, DOLLARS));
}
