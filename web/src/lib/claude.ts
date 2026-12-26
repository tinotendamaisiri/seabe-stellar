import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { getVercelOidcToken } from "@vercel/oidc";
import type { z } from "zod";

/**
 * One small model does all of the work. On eight apps from six countries it
 * named the same owners as Sonnet, at about a quarter of the price.
 */
export const FAST = "anthropic/claude-haiku-5.5";

/** Claude through the Vercel AI Gateway, signed in as this Vercel project. */
async function claude() {
  const apiKey = process.env.AI_GATEWAY_API_KEY ?? (await getVercelOidcToken());
  return new Anthropic({ apiKey, baseURL: "https://ai-gateway.vercel.sh", timeout: 60_000 });
}

/** One call whose reply must fit `schema`. Also returns the raw content. */
export async function ask<S extends z.ZodType>(options: {
  model: string;
  schema: S;
  system: string;
  prompt: string | Anthropic.ContentBlockParam[];
  effort?: "low" | "medium" | "high";
  tools?: Anthropic.ToolUnion[];
}): Promise<{ value: z.infer<S>; content: Anthropic.ContentBlock[] }> {
  const client = await claude();
  const reply = await client.messages.parse({
    model: options.model,
    max_tokens: 8000,
    system: options.system,
    messages: [{ role: "user", content: options.prompt }],
    tools: options.tools,
    output_config: { effort: options.effort ?? "low", format: zodOutputFormat(options.schema) },
  });
  if (reply.stop_reason !== "end_turn" || !reply.parsed_output) {
    throw new Error(`The AI gave no usable answer (${reply.stop_reason})`);
  }
  return { value: reply.parsed_output, content: reply.content };
}
