import { z } from "zod";
import { count } from "@/lib/allowance";
import { endDay } from "@/lib/meeting";
import { onOwnDevice, respond } from "@/lib/requests";
import { stream } from "@/lib/stream";

/** A long talk between eight agents takes a few minutes. */
export const maxDuration = 300;

type Context = { params: Promise<{ address: string }> };

/** Someone clocks out of a job. Their agent meets the others, and what most people want is bought. */
export async function POST(request: Request, { params }: Context) {
  try {
    const { street, address } = await onOwnDevice(request, (await params).address);
    const { job } = z.object({ job: z.string().max(60) }).parse(await request.json());
    await count(request, "clock-out", address);
    return stream(endDay(street, { address, job }));
  } catch (error) {
    return respond(() => Promise.reject(error));
  }
}
