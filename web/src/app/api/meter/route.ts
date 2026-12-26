import { z } from "zod";
import { fundChannel } from "@/lib/agent";
import { type Channel, channelAddress, findChannel, isSigned, openChannel } from "@/lib/channel";
import { explorerContractAt, leftFor, type Plan, read } from "@/lib/chain";
import { memberKey } from "@/lib/fingerprint";
import { slowDown, tooMany } from "@/lib/limit";
import { PEOPLE } from "@/lib/people";
import { getSession } from "@/lib/session";
import { streamSteps } from "@/lib/stream";
import { byCompany } from "@/lib/tally";
import { ToolShape } from "@/lib/tool-shape";
import { KeyShape, VoucherShape } from "@/lib/voucher";

export const maxDuration = 120;

/** Dollars that go into a channel at a time. */
const FILL = 0.5;
const LOW = 1_000_000n; // 10 cents

const refuse = (error: string, status: number) => Response.json({ error }, { status });

/**
 * What a computer needs to pay by the token: its channel, which is opened on
 * the first call, the family's rate, and which company each AI tool leads to.
 */
export async function POST(request: Request) {
  const session = await getSession();
  const body = z
    .object({ key: KeyShape, tools: z.array(ToolShape).max(30) })
    .safeParse(await request.json().catch(() => null));
  if (!session?.person) return refuse("This code doesn’t work.", 401);
  if (!body.success) return refuse("We can’t read this.", 400);
  if (await tooMany("meter", 60, 15)) return slowDown();
  const { planId, salt, person } = session;
  const { key, tools } = body.data;

  let channel: Channel | null = await findChannel(planId, key);
  if (!channel) {
    await openChannel(planId, key);
    channel = { address: channelAddress(planId, key), balance: 0n, collected: 0n };
  }
  const [plan, companies] = await Promise.all([
    read<Plan>("get_plan", { id: planId }),
    byCompany(session, tools),
  ]);
  const rate = new Map(plan.rule.rates).get("TOKENS");
  return Response.json({
    person: PEOPLE[person],
    channel: {
      address: channel.address,
      balance: String(channel.balance),
      collected: String(channel.collected),
      url: explorerContractAt(channel.address),
    },
    rate: rate && { price: String(rate.price), per: rate.per, dailyMax: Number(rate.daily_max) },
    left: String(leftFor(plan, memberKey(salt, person).publicKey())),
    companies: companies.map(({ name, status, items }) => ({
      name,
      status,
      tools: items.map((t) => t.app),
    })),
  });
}

/** Puts dollars from the sponsor's wallet on Arc into the channel on Stellar. */
export async function PUT(request: Request) {
  const session = await getSession();
  const body = z.object({ key: KeyShape }).safeParse(await request.json().catch(() => null));
  if (!session?.person || !body.success) return refuse("This code doesn’t work.", 401);
  if (await tooMany("fill", 6, 60)) return slowDown();
  const channel = await findChannel(session.planId, body.data.key);
  if (!channel) return refuse("Open the channel first.", 409);
  if (channel.balance >= LOW) return refuse("It still has money.", 409);
  return streamSteps(fundChannel(session.planId, FILL, channel.address));
}

/** Takes one signed payment. It costs nothing until the pot collects the last one. */
export async function PATCH(request: Request) {
  const session = await getSession();
  const body = VoucherShape.safeParse(await request.json().catch(() => null));
  if (!session?.person || !body.success) return refuse("This code doesn’t work.", 401);
  if (await tooMany("pay", 400, 15)) return slowDown();
  if (!(await isSigned(session.planId, body.data))) return refuse("That payment isn’t signed.", 400);
  return Response.json({ received: body.data.total });
}
