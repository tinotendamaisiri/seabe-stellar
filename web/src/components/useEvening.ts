import { useCallback, useRef, useState } from "react";
import { readSteps } from "@/lib/steps";
import type { Step } from "@/lib/types";
import { follow, type Progress } from "./Meeting";

/** How long a step stays before the next one, so that a person can read along. */
function pause(step: Step, behind: number): number {
  // Everyone speaks at once, so the more is still to come, the quicker it goes. All of it stays on the page.
  if (step.type === "said") return Math.min(4500, 1200 + step.line.text.length * 14) / (1 + behind / 3);
  // The companies slow down and stop on this one, and then there is something to read.
  if (step.type === "buying") return 6000;
  return step.type === "decided" || step.type === "seated" ? 1200 : 0;
}

/**
 * Plays a meeting at the pace of a reader, while the server is already further
 * on. When the agents are done, `goOn` hands their ticket back, and the money moves.
 */
export function useEvening() {
  const [progress, setProgress] = useState<Progress>();
  const meetings = useRef<Progress[]>([]);

  const show = useCallback((step: Step) => {
    meetings.current = follow(meetings.current, step);
    setProgress(meetings.current.at(-1));
  }, []);

  const play = useCallback(
    async (reply: Response, goOn: (ticket: string) => Promise<Response>) => {
      const waiting: Step[] = [];
      let wake = () => {};
      let isDone = false;
      const reading = (async () => {
        try {
          for (let next: Response | null = reply; next; ) {
            const steps = readSteps(next);
            next = null;
            for await (const step of steps) {
              if (step.type === "paused") next = await goOn(step.ticket);
              waiting.push(step);
              wake();
            }
          }
        } finally {
          isDone = true;
          wake();
        }
      })();
      // What went wrong while reading is thrown below, once everything before it was shown.
      reading.catch(() => undefined);
      for (;;) {
        const step = waiting.shift();
        if (step) {
          show(step);
          await new Promise((done) => setTimeout(done, pause(step, waiting.length)));
        } else if (isDone) {
          return reading;
        } else {
          await new Promise<void>((done) => (wake = done));
        }
      }
    },
    [show],
  );

  const clear = useCallback(() => {
    meetings.current = [];
    setProgress(undefined);
  }, []);
  return { progress, play, clear };
}
