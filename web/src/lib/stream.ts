import { apology } from "./requests";
import type { Step } from "./types";

/** Sends each step of an evening as one line of JSON, as soon as it happens. */
export function stream(steps: AsyncIterable<Step>): Response {
  const encoder = new TextEncoder();
  let isWatched = true;
  const body = new ReadableStream({
    async start(controller) {
      const show = (step: Step) => {
        // The meeting goes on when someone closes the page: money may be moving.
        if (isWatched) controller.enqueue(encoder.encode(`${JSON.stringify(step)}\n`));
      };
      try {
        for await (const step of steps) show(step);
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
