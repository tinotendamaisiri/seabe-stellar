import { z } from "zod";
import { fundChannel } from "@/lib/agent";
import { AppShape } from "@/lib/app-shape";
import { type Channel, channelAddress, findChannel, isSigned, openChannel } from "@/lib/channel";
import { leftFor, type Plan, read } from "@/lib/chain";
import { familyChoice, SKIP } from "@/lib/choice";
import { memberKey } from "@/lib/fingerprint";
import { slowDown, tooMany } from "@/lib/limit";
import { getKey } from "@/lib/session";
import { receipts, streamSteps } from "@/lib/stream";
import { byCompany } from "@/lib/tally";
import { KeyShape, VoucherShape } from "@/lib/voucher";

export const maxDuration = 120;

/** Dollars that go into a channel at a time. */
const FILL = 0.5;
const LOW = 1_000_000n; // 10 cents

const refuse = (error: string, status: number) => Response.json({ error }, { status });

/** A computer's own key. Other sources can't pay, so they learn nothing here. */
async function getComputer() {
  const key = await getKey();
  return key?.kind === "computer" ? key : null;
}

/**
 * What a computer needs to pay by the token: its own channel, which is opened
 * on the first call, the price of a token, and which of its tools to pay for.
 */
export async function POST(request: Request) {
  const computer = await getComputer();
  const body = z
    .object({ key: KeyShape, tools: z.array(AppShape).max(30) })
    .safeParse(await request.json().catch(() => null));
  if (!computer) return refuse("This key doesn’t work.", 401);
  if (!body.success) return refuse("We can’t read this.", 400);
  if (await tooMany("meter", 60, 15)) return slowDown();
  const { planId, salt, person } = computer;
  const { key, tools } = body.data;

  let channel: Channel | null = await findChannel(planId, key);
  if (!channel) {
    await openChannel(planId, key);
    channel = { address: channelAddress(planId, key), balance: 0n, collected: 0n };
  }
  const [plan, companies] = await Promise.all([
    read<Plan>("get_plan", { id: planId }),
    byCompany(tools.map((tool, place) => ({ ...tool, place }))),
  ]);
  const rate = new Map(plan.rule.rates).get("TOKENS");
  const open = rate && !plan.paused && leftFor(plan, memberKey(salt, person).publicKey()) > 0n;
  const bought = await Promise.all(
    companies.map(async ({ items, finding }) => {
      const share = finding.share ?? (await familyChoice(computer, items[0].app, finding));
      return share && share !== SKIP ? items.map((tool) => tool.place) : [];
    }),
  );
  return Response.json({
    channel: {
      address: channel.address,
      balance: String(channel.balance),
      collected: String(channel.collected),
    },
    rate: rate && { price: String(rate.price), per: rate.per, dailyMax: Number(rate.daily_max) },
    /** The tools whose tokens lead to a share, by their place in the list, one group per company. */
    pays: open ? bought.filter((group) => group.length > 0) : [],
  });
}

/** Puts dollars from the sponsor's wallet on Arc into the channel on Stellar. */
export async function PUT(request: Request) {
  const computer = await getComputer();
  const body = z.object({ key: KeyShape }).safeParse(await request.json().catch(() => null));
  if (!computer || !body.success) return refuse("This key doesn’t work.", 401);
  if (await tooMany("fill", 6, 60)) return slowDown();
  const channel = await findChannel(computer.planId, body.data.key);
  if (!channel) return refuse("Open the channel first.", 409);
  if (channel.balance >= LOW) return refuse("It still has money.", 409);
  return streamSteps(receipts(fundChannel(computer.planId, FILL, channel.address)));
}

/** Takes one signed payment. It costs nothing until the pot collects the last one. */
export async function PATCH(request: Request) {
  const computer = await getComputer();
  const body = VoucherShape.safeParse(await request.json().catch(() => null));
  if (!computer || !body.success) return refuse("This key doesn’t work.", 401);
  if (await tooMany("pay", 400, 15)) return slowDown();
  if (!(await isSigned(computer.planId, body.data))) return refuse("That payment isn’t signed.", 400);
  return Response.json({ received: body.data.total });
}
