import { z } from "zod";
import { fundChannel } from "@/lib/agent";
import { type Channel, channelAddress, findChannel, openChannel } from "@/lib/channel";
import { explorerContractAt, fromUsd, leftFor, type Plan, read, worth } from "@/lib/chain";
import { dayFingerprint, memberKey } from "@/lib/fingerprint";
import { slowDown, tooMany } from "@/lib/limit";
import { PEOPLE } from "@/lib/people";
import { getSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";
import { KeyShape } from "@/lib/voucher";

export const maxDuration = 120;

const Body = z.object({
  key: KeyShape,
  /** What each AI tool has used today, to learn what is still unpaid. */
  tools: z.array(z.object({ app: z.string().max(80), units: z.number().int().min(0) })).max(40),
  date: z.iso.date(),
});

/** Dollars that go into a channel at a time. They come back if they aren't used. */
const FILL = 0.5;
const LOW = 1_000_000n; // 10 cents

/**
 * What a computer needs to pay by the token: its channel, opened on the first
 * call, the family's rate, and how many tokens of today are already paid for.
 */
export async function POST(request: Request) {
  const session = await getSession();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!session?.person) return Response.json({ error: "This code doesn’t work." }, { status: 401 });
  if (!body.success) return Response.json({ error: "We can’t read this." }, { status: 400 });
  if (await tooMany("meter", 60, 15)) return slowDown();
  const { planId, salt, person, device } = session;
  const { key, tools, date } = body.data;

  let channel: Channel | null = await findChannel(planId, key);
  if (!channel) {
    await openChannel(planId, key);
    channel = { address: channelAddress(planId, key), balance: 0n, collected: 0n };
  }
  const member = memberKey(salt, person).publicKey();
  const plan = await read<Plan>("get_plan", { id: planId });
  const paid = await Promise.all(
    tools.map(async ({ app, units }) => {
      const usage = { app, units, kind: "TOKENS", date, source: device } as const;
      const counted = await read<bigint>("get_counted", { day: dayFingerprint(member, usage) });
      const due = worth(plan, member, "TOKENS", BigInt(units), counted);
      return { app, counted: Number(counted), due: typeof due === "string" ? due : due.toString() };
    }),
  );
  const rate = new Map(plan.rule.rates).get("TOKENS");
  return Response.json({
    person: PEOPLE[person],
    channel: {
      address: channel.address,
      balance: channel.balance.toString(),
      collected: channel.collected.toString(),
      url: explorerContractAt(channel.address),
    },
    rate: rate && { price: rate.price.toString(), per: rate.per, dailyMax: Number(rate.daily_max) },
    left: fromUsd(leftFor(plan, member)),
    tools: paid,
  });
}

/** Puts dollars from the sponsor's wallet on Arc into the channel on Stellar. */
export async function PUT(request: Request) {
  const session = await getSession();
  const body = z.object({ key: KeyShape }).safeParse(await request.json().catch(() => null));
  if (!session?.person || !body.success) {
    return Response.json({ error: "This code doesn’t work." }, { status: 401 });
  }
  if (await tooMany("fill", 6, 60)) return slowDown();
  const channel = await findChannel(session.planId, body.data.key);
  if (!channel) return Response.json({ error: "Open the channel first." }, { status: 409 });
  if (channel.balance >= LOW) return Response.json({ error: "It still has money." }, { status: 409 });
  return streamSteps(fundChannel(session.planId, FILL, channel.address));
}
