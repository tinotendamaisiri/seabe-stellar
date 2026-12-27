import { z } from "zod";
import { answer, endDay } from "@/lib/meeting";
import { onOwnDevice, respond } from "@/lib/requests";
import { stream } from "@/lib/stream";

/** A long talk between eight agents takes a few minutes. */
export const maxDuration = 300;

type Context = { params: Promise<{ address: string }> };

/** Someone clocks out of a job. The steps end with a verdict, if there is one to answer. */
export async function POST(request: Request, { params }: Context) {
  return guarded(async () => {
    const { street, address } = await onOwnDevice(request, (await params).address);
    const { job } = z.object({ job: z.string().max(60) }).parse(await request.json());
    return stream(endDay(street, { address, job }));
  });
}

/** Their answer to the verdict. */
export async function PUT(request: Request, { params }: Context) {
  return guarded(async () => {
    const { address } = await onOwnDevice(request, (await params).address);
    const { held, isIn } = z.object({ held: z.string(), isIn: z.boolean() }).parse(await request.json());
    return stream(answer(address, held, isIn));
  });
}

async function guarded(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    return respond(() => Promise.reject(error));
  }
}
