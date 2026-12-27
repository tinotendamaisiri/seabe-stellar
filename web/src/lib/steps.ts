import type { Step } from "./types";

/** Reads the steps of an evening as they arrive, one line of JSON each. */
export async function* readSteps(response: Response): AsyncGenerator<Step> {
  if (!response.ok || !response.body) throw new Error((await response.json()).error);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (rest + value).split("\n");
    rest = lines.pop()!;
    for (const line of lines) yield JSON.parse(line);
  }
}
