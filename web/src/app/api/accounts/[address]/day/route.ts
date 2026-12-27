import { BadRequest } from "@/lib/errors";
import { endDay } from "@/lib/meeting";
import { onOwnDevice } from "@/lib/requests";
import { stream } from "@/lib/stream";

/** A long talk between eight agents takes a few minutes. */
export const maxDuration = 300;

type Context = { params: Promise<{ address: string }> };

/** Ends one person's day. Only their own device can ask for it. */
export async function POST(request: Request, { params }: Context) {
  try {
    const { street, address } = await onOwnDevice(request, (await params).address);
    return stream(endDay(street, address));
  } catch (error) {
    if (!(error instanceof BadRequest)) throw error;
    return Response.json({ error: error.message }, { status: error.status });
  }
}
