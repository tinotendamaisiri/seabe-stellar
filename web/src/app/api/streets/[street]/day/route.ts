import { endDay } from "@/lib/meeting";
import { apology, StreetId } from "@/lib/requests";
import type { Step } from "@/lib/types";

/** A long talk between eight agents takes a few minutes. */
export const maxDuration = 300;

type Context = { params: Promise<{ street: string }> };

/** Ends the day and sends each step as one line of JSON, as soon as it happens. */
export async function POST(_: Request, { params }: Context) {
  const street = StreetId.safeParse((await params).street);
  if (!street.success) return Response.json({ error: "No such street" }, { status: 400 });
  const encoder = new TextEncoder();
  let isWatched = true;
  const body = new ReadableStream({
    async start(controller) {
      const show = (step: Step) => {
        // The meeting goes on when someone closes the page: money may be moving.
        if (isWatched) controller.enqueue(encoder.encode(`${JSON.stringify(step)}\n`));
      };
      try {
        for await (const step of endDay(street.data)) show(step);
      } catch (error) {
        console.error(error);
        show({ type: "stopped", reason: apology(error) });
      }
      if (isWatched) controller.close();
    },
    cancel() {
      isWatched = false;
    },
  });
  return new Response(body, {
    headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" },
  });
}
