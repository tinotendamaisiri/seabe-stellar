import { randomBytes } from "node:crypto";
import { z } from "zod";
import deployment from "@/deployment.json";
import { explorerTx, MARKET, type Rate, usd, write } from "@/lib/chain";
import { readFamily } from "@/lib/family";
import { memberKey } from "@/lib/fingerprint";
import { slowDown, tooMany } from "@/lib/limit";
import { PERSON_IDS } from "@/lib/people";
import { getSession, setSession } from "@/lib/session";
import type { Kind } from "@/lib/usage";

export const maxDuration = 60;

const Rule = z.object({
  centsPerHour: z.number().min(1).max(500),
  hoursPerDay: z.number().min(0.5).max(8),
  /** For every thousand AI tokens. */
  centsPerThousand: z.number().min(0.01).max(10),
  tokensPerDay: z.number().int().min(1_000).max(10_000_000),
  monthlyCap: z.number().min(1).max(20),
});

const minutes = (hours: number) => BigInt(Math.round(hours * 60));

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
  const { centsPerHour, hoursPerDay, centsPerThousand, tokensPerDay, monthlyCap } = rule.data;
  const { value: planId, hash } = await write<number>("sponsor", "create_plan", {
    sponsor: deployment.sponsor,
    members: PERSON_IDS.map((person) => memberKey(salt, person).publicKey()),
    token: deployment.usdc,
    rule: {
      rates: new Map<Kind, Rate>([
        ["SCREEN", { price: usd(centsPerHour / 100), per: 60, daily_max: minutes(hoursPerDay) }],
        ["TOKENS", { price: usd(centsPerThousand / 100), per: 1_000, daily_max: BigInt(tokensPerDay) }],
      ]),
      period_cap: usd(monthlyCap),
      split: new Map([[MARKET, 10_000]]),
    },
    // It starts empty. Dollars come over from the sponsor's wallet when needed.
    deposit: 0n,
  });
  const session = { planId, salt, memory: {} };
  await setSession(session);
  return Response.json({ family: await readFamily(session), url: explorerTx(hash) });
}
