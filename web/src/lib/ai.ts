import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { getVercelOidcToken } from "@vercel/oidc";
import type { z } from "zod";
import type { Source } from "./types";

/**
 * The AI, either straight from its maker or through the Vercel AI Gateway. On
 * Vercel the app signs in as its own project and needs no key at all.
 */
async function connect(): Promise<{ client: Anthropic; model: string }> {
  const { ANTHROPIC_API_KEY, AI_GATEWAY_API_KEY, SEABE_MODEL } = process.env;
  const timeout = 60_000;
  if (ANTHROPIC_API_KEY) {
    const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY, timeout });
    return { client, model: SEABE_MODEL ?? "claude-haiku-5-5" };
  }
  const apiKey = AI_GATEWAY_API_KEY || (await getVercelOidcToken());
  const client = new Anthropic({ apiKey, baseURL: "https://ai-gateway.vercel.sh", timeout });
  return { client, model: SEABE_MODEL ?? "anthropic/claude-haiku-5.5" };
}

/** Something the AI can look up while it thinks. */
export type Tool = {
  name: string;
  description: string;
  /** What the one text argument means. */
  asks: string;
  run: (query: string) => Promise<unknown>;
};

type Question<S extends z.ZodType> = {
  schema: S;
  system: string;
  prompt: string;
  tools?: Tool[];
  /** How many times it may search the web. */
  searches?: number;
};

/** Rounds of looking things up before it has to answer. */
const MAX_LOOKUPS = 5;

/** Asks one question, lets the AI look things up, and returns what fits `schema`. */
export async function ask<S extends z.ZodType>(
  question: Question<S>,
): Promise<{ value: z.infer<S>; sources: Source[] }> {
  const { schema, system, prompt, tools = [], searches = 0 } = question;
  const { client, model } = await connect();
  const sources = new Map<string, Source>();
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
  const offered: Anthropic.ToolUnion[] = tools.map(({ name, description, asks }) => ({
    name,
    description,
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: asks } },
      required: ["query"],
    },
  }));
  if (searches > 0) {
    // The gateway drops the newer web search versions without an error, and the
    // model then answers from memory.
    offered.push({ type: "web_search_20250305", name: "web_search", max_uses: searches });
  }

  for (let turn = 0; ; turn++) {
    const reply = await client.messages.parse({
      model,
      max_tokens: 6000,
      system,
      messages,
      ...(offered.length > 0 && {
        tools: offered,
        tool_choice: { type: turn < MAX_LOOKUPS ? "auto" : "none" } as const,
      }),
      output_config: { effort: "low", format: zodOutputFormat(schema) },
    });
    for (const block of reply.content) {
      if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
        for (const { url, title } of block.content) sources.set(url, { url, title });
      }
    }
    if (reply.stop_reason === "end_turn" && reply.parsed_output) {
      return { value: reply.parsed_output, sources: [...sources.values()] };
    }
    const more = reply.stop_reason === "tool_use" || reply.stop_reason === "pause_turn";
    if (!more || turn >= MAX_LOOKUPS) {
      throw new Error(`The AI gave no usable answer (${reply.stop_reason})`);
    }
    messages.push({ role: "assistant", content: reply.content });
    const calls = reply.content.filter((block) => block.type === "tool_use");
    if (calls.length > 0) {
      messages.push({
        role: "user",
        content: await Promise.all(calls.map((call) => answer(call, tools))),
      });
    }
  }
}

async function answer(
  call: Anthropic.ToolUseBlock,
  tools: Tool[],
): Promise<Anthropic.ToolResultBlockParam> {
  const { query } = call.input as { query?: string };
  try {
    const tool = tools.find((t) => t.name === call.name);
    if (!tool || !query) throw new Error("No such lookup");
    const content = JSON.stringify(await tool.run(query));
    return { type: "tool_result", tool_use_id: call.id, content };
  } catch (error) {
    const content = `That didn't work: ${(error as Error).message}`;
    return { type: "tool_result", tool_use_id: call.id, content, is_error: true };
  }
}

/** Whether the AI account ran out of credit, which no retry will fix. */
export const isOutOfCredit = (error: unknown) =>
  (error as { status?: number } | null)?.status === 402;
