import { z } from "zod";
import { ask, FAST } from "./claude";

export type Note = { en: string; sn: string };

const Reply = z.object({ sn: z.string() });

/**
 * The Shona version of a note. The English is ours, so its facts are fixed; if
 * the translation loses one of `keep`, the English is shown instead.
 */
export async function withShona(en: string, keep: string[]): Promise<Note> {
  try {
    const { value } = await ask({
      model: FAST,
      schema: Reply,
      system:
        "Translate a short message from a savings app into simple, warm, everyday Shona. Keep " +
        "company names, numbers and money amounts exactly as they are. Add nothing.",
      prompt: en,
    });
    if (keep.every((fact) => value.sn.includes(fact))) return { en, sn: value.sn };
  } catch (error) {
    console.error("Shona translation failed", error);
  }
  return { en, sn: en };
}
