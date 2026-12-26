import { Keypair } from "@stellar/stellar-sdk";
import { z } from "zod";
import deployment from "@/deployment.json";
import { explorerTx, usd, write } from "@/lib/chain";
import { readFamily } from "@/lib/family";
import { slowDown, tooMany } from "@/lib/limit";
import { getSession, setSession } from "@/lib/session";

export const maxDuration = 60;

const Rule = z.object({
  matchPercent: z.number().min(1).max(10),
  monthlyCap: z.number().min(1).max(20),
  maxPurchase: z.number().min(10).max(500),
});

const DEPOSIT = 20;

export async function GET() {
  const session = await getSession();
  return Response.json({ family: session && (await readFamily(session)) });
}

/** Opens a plan with test dollars, for a family member made up on the spot. */
export async function POST(request: Request) {
  const rule = Rule.safeParse(await request.json().catch(() => null));
  if (!rule.success) return Response.json({ error: "Please check the rule." }, { status: 400 });
  if (await tooMany("plan", 10, 30)) return slowDown();

  const member = Keypair.random().publicKey();
  const { value: planId, hash } = await write<number>("sponsor", "create_plan", {
    sponsor: deployment.sponsor,
    member,
    rule: {
      match_bps: Math.round(rule.data.matchPercent * 100),
      period_cap: usd(rule.data.monthlyCap),
      max_purchase: usd(rule.data.maxPurchase),
    },
    deposit: usd(DEPOSIT),
  });
  const session = { planId, member, memory: {} };
  await setSession(session);
  return Response.json({ family: await readFamily(session), url: explorerTx(hash) });
}
