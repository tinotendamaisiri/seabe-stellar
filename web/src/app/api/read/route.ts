import { z } from "zod";
import { slowDown, tooMany } from "@/lib/limit";
import { readUsage } from "@/lib/reader";
import { getSession } from "@/lib/session";
import { isTodaySomewhere } from "@/lib/usage";

export const maxDuration = 60;

const Body = z.object({
  shared: z.union([
    z.object({ text: z.string().trim().min(3).max(8_000) }),
    z.object({ image: z.string().regex(/^[A-Za-z0-9+/=]+$/).max(3_000_000) }),
  ]),
  today: z.iso.date().refine(isTodaySomewhere),
});

/** For phones that can't tell us themselves: reads a picture or pasted text. */
export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!session || !body.success) {
    return Response.json({ error: "We can’t read this." }, { status: 400 });
  }
  if (await tooMany("read", 20, 15)) return slowDown();
  return Response.json(await readUsage(body.data.shared, body.data.today));
}
