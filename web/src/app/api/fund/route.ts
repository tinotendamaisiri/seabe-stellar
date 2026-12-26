import deployment from "@/deployment.json";
import { fund } from "@/lib/agent";
import { type Plan, read } from "@/lib/chain";
import { slowDown, tooMany } from "@/lib/limit";
import { getSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";

export const maxDuration = 60;

const DOLLARS = 0.5;

/** Starts a transfer from the sponsor's wallet on the other blockchain. */
export async function POST() {
  const session = await getSession();
  const plan = session && (await read<Plan>("get_plan", { id: session.planId }));
  if (!session || plan?.token !== deployment.usdc) {
    return Response.json({ error: "This plan holds test dollars only." }, { status: 400 });
  }
  if (await tooMany("fund", 6, 60)) return slowDown();
  return streamSteps(fund(session.planId, DOLLARS));
}
