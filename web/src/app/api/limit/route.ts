import { z } from "zod";
import { ensureAccount, explorerTx, usd, write } from "@/lib/chain";
import { readFamily } from "@/lib/family";
import { memberKey } from "@/lib/fingerprint";
import { slowDown, tooMany } from "@/lib/limit";
import { PERSON_IDS } from "@/lib/people";
import { getSession } from "@/lib/session";

export const maxDuration = 60;

const Body = z.object({ person: z.enum(PERSON_IDS), dollars: z.number().min(0).max(100).nullable() });

/** One member's own limit. They sign it themselves, and the app pays the fee. */
export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!session || !body.success) {
    return Response.json({ error: "Please enter an amount in dollars." }, { status: 400 });
  }
  if (await tooMany("limit", 20, 15)) return slowDown();
  const { person, dollars } = body.data;
  if (session.person && session.person !== person) {
    return Response.json({ error: "This phone can only change its own limit." }, { status: 403 });
  }
  const member = memberKey(session.salt, person);
  await ensureAccount(member.publicKey());
  const { hash } = await write(
    "sponsor",
    "set_member_cap",
    {
      id: session.planId,
      member: member.publicKey(),
      cap: dollars === null ? undefined : usd(dollars),
    },
    { cosigner: member },
  );
  return Response.json({ family: await readFamily(session), url: explorerTx(hash) });
}
