import { z } from "zod";
import { count } from "@/lib/allowance";
import { endDay, resume } from "@/lib/meeting";
import { onOwnDevice, respond } from "@/lib/requests";
import { stream } from "@/lib/stream";

/** A long talk between eight agents takes a few minutes, and so can the way to Stellar. */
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

/** The agents have decided. Now the money moves and the share is bought. */
export async function PUT(request: Request, { params }: Context) {
  try {
    const { address } = await onOwnDevice(request, (await params).address);
    const { ticket } = z.object({ ticket: z.string().max(2_000_000) }).parse(await request.json());
    return stream(resume(ticket, address));
  } catch (error) {
    return respond(() => Promise.reject(error));
  }
}
