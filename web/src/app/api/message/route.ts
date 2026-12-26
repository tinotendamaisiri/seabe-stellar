import { randomBytes } from "node:crypto";
import { z } from "zod";
import { handleMessage, handlePayment } from "@/lib/agent";
import { slowDown, tooMany } from "@/lib/limit";
import { PERSON_IDS } from "@/lib/people";
import { getSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";

export const maxDuration = 120;

const Who = z.object({ person: z.enum(PERSON_IDS) });
const Body = z.union([
  Who.extend({ text: z.string().trim().min(1).max(1000) }),
  Who.extend({
    shop: z.string().trim().min(2).max(80),
    place: z.string().trim().max(80),
    amount: z.number().positive().max(1e9),
    currency: z.string().regex(/^[A-Z]{3}$/),
  }),
]);

/** A payment message, or a purchase typed in to try the agent on any shop. */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Set a rule first." }, { status: 401 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json({ error: "Please check the shop and the amount." }, { status: 400 });
  }
  if (await tooMany("message", 20, 15)) return slowDown();
  const { data } = body;
  if ("text" in data) return streamSteps(handleMessage(session, data.person, data.text));
  const { person, ...typed } = data;
  // Only a payment message has a code of its own.
  const reference = randomBytes(8).toString("hex");
  return streamSteps(handlePayment(session, person, { ...typed, reference }));
}
