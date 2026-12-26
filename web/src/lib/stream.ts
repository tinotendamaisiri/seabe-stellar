import type { Step } from "./agent";

/** Sends each step as one line of JSON, as soon as it happens. */
export function streamSteps(steps: AsyncGenerator<Step, unknown>): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const send = (step: Step) => controller.enqueue(encoder.encode(`${JSON.stringify(step)}\n`));
      try {
        for await (const step of steps) send(step);
      } catch (error) {
        console.error(error);
        send({
          type: "stopped",
          code: "Error",
          reason:
            (error as { status?: number }).status === 402
              ? "The demo has used up its AI budget for now, so the agent can't read new messages. Nothing was spent."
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
