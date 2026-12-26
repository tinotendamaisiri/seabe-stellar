import { randomBytes } from "node:crypto";
import { z } from "zod";
import deployment from "@/deployment.json";
import { explorerTx, usd, write } from "@/lib/chain";
import { readFamily } from "@/lib/family";
import { memberKey } from "@/lib/fingerprint";
import { slowDown, tooMany } from "@/lib/limit";
import { PERSON_IDS } from "@/lib/people";
import type { Market } from "@/lib/shelf";
import { getSession, setSession } from "@/lib/session";

export const maxDuration = 60;

const Rule = z.object({
  matchPercent: z.number().min(1).max(10),
  monthlyCap: z.number().min(1).max(20),
  maxPurchase: z.number().min(10).max(500),
  /** Percent of the cap for shares in Harare. The rest of the world gets the rest. */
  hararePercent: z.number().int().min(0).max(100),
  /** Start empty and bring dollars over from the other blockchain. */
  crossChain: z.boolean(),
});

const DEPOSIT = 20;

export async function GET() {
  const session = await getSession();
  return Response.json({ family: session && (await readFamily(session)) });
}

/** Opens a pot for a family made up on the spot. */
export async function POST(request: Request) {
  const rule = Rule.safeParse(await request.json().catch(() => null));
  if (!rule.success) return Response.json({ error: "Please check the rule." }, { status: 400 });
  if (await tooMany("plan", 10, 30)) return slowDown();

  const salt = randomBytes(16).toString("hex");
  const { crossChain } = rule.data;
  const { value: planId, hash } = await write<number>("sponsor", "create_plan", {
    sponsor: deployment.sponsor,
    members: PERSON_IDS.map((person) => memberKey(salt, person).publicKey()),
    token: crossChain ? deployment.usdc : deployment.token,
    rule: {
      match_bps: Math.round(rule.data.matchPercent * 100),
      period_cap: usd(rule.data.monthlyCap),
      max_purchase: usd(rule.data.maxPurchase),
      split: new Map<Market, number>([
        ["HARARE", rule.data.hararePercent * 100],
        ["WORLD", (100 - rule.data.hararePercent) * 100],
      ]),
    },
    deposit: crossChain ? 0n : usd(DEPOSIT),
  });
  const session = { planId, salt, memory: {} };
  await setSession(session);
  return Response.json({ family: await readFamily(session), url: explorerTx(hash) });
}
