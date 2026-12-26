import { z } from "zod";
import { slowDown, tooMany } from "@/lib/limit";
import { BYTES } from "@/lib/minutes";
import { PERSON_IDS } from "@/lib/people";
import { getSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";
import { handleMinutes } from "@/lib/tally";
import { isRecent, isTodaySomewhere } from "@/lib/usage";

export const maxDuration = 120;

const Body = z.object({
  person: z.enum(PERSON_IDS).optional(),
  /** The date where the person is. */
  today: z.iso.date().refine(isTodaySomewhere),
  date: z.iso.date(),
  apps: z
    .array(
      z.object({
        /** An app's name, or a website's address without the page. */
        app: z.string().trim().min(1).max(80),
        storeId: z.string().regex(/^[\w.-]+$/).max(150).optional(),
        /** When it was in front: one bit for each minute of the day, in base64. */
        minutes: z
          .string()
          .max(240)
          .transform((text) => new Uint8Array(Buffer.from(text, "base64")))
          .refine((bits) => bits.length === BYTES),
      }),
    )
    .min(1)
    .max(12),
  /** Buy the shares too. Devices ask for it the morning after. */
  invest: z.boolean(),
});

/** When each app and website was used on one device, on one day. */
export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!session) return Response.json({ error: "Set up a pot first." }, { status: 401 });
  if (!body.success || !isRecent(body.data.date, body.data.today)) {
    return Response.json({ error: "We can’t read this usage." }, { status: 400 });
  }
  if (await tooMany("minutes", 60, 15)) return slowDown();
  const { invest, date, apps } = body.data;
  const person = session.person ?? body.data.person ?? "you";
  return streamSteps(handleMinutes(session, { person, date, apps }, invest));
}
