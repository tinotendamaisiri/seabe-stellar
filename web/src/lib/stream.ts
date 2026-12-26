import type { Step } from "./agent";

/** Sends each step as one line of JSON, as soon as it happens. */
export function streamSteps(steps: AsyncGenerator<Step | Receipt, unknown>): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const send = (step: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(step)}\n`));
      try {
        for await (const step of steps) send(step);
      } catch (error) {
        console.error(error);
        send({
          type: "stopped",
          code: "Error",
          reason:
            (error as { status?: number }).status === 402
              ? "The demo has used up its AI budget for now, so the agent can't look up new apps. Nothing was spent."
              : "Something went wrong on our side. Check the balance above before you try again.",
        });
      }
      controller.close();
    },
  });
  return new Response(body, {
    headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" },
  });
}

/** All that a computer or another site gets to see. */
export type Receipt = { type: "received" } | { type: "moving"; transfer: string };

/**
 * Reporting goes one way. Whoever reports learns that it arrived, and is asked
 * to check back on dollars that are on their way, without learning how many.
 */
export async function* receipts(steps: AsyncGenerator<Step, unknown>): AsyncGenerator<Receipt> {
  let arrived = false;
  for await (const step of steps) {
    arrived = true;
    if ("transfer" in step) yield { type: "moving", transfer: step.transfer };
  }
  if (arrived) yield { type: "received" };
}
