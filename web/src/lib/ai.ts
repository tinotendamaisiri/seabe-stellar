import Anthropic from "@anthropic-ai/sdk";
import { getVercelOidcToken } from "@vercel/oidc";
import { z } from "zod";
import { models } from "./models";
import type { Source } from "./types";

/**
 * The AI, either straight from its maker or through the Vercel AI Gateway. On
 * Vercel the app signs in as its own project and needs no key at all.
 */
async function connect(): Promise<{ client: Anthropic; extra?: object }> {
  const { ANTHROPIC_API_KEY, AI_GATEWAY_API_KEY, SEABE_PROVIDER } = process.env;
  const timeout = 60_000;
  if (ANTHROPIC_API_KEY) return { client: new Anthropic({ apiKey: ANTHROPIC_API_KEY, timeout }) };
  const apiKey = AI_GATEWAY_API_KEY || (await getVercelOidcToken());
  // For example "token-pass", so that a meeting can't spend anything beyond a prepaid plan.
  const extra = SEABE_PROVIDER && { providerOptions: { gateway: { only: [SEABE_PROVIDER] } } };
  const client = new Anthropic({ apiKey, baseURL: "https://ai-gateway.vercel.sh", timeout });
  return { client, ...(extra && { extra }) };
}

/** Something the AI can look up while it thinks. A `url` in what it returns counts as a source. */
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
  /** Rounds of looking things up before it has to answer. */
  lookups?: number;
  /** The AI to ask, or else the usual one. */
  model?: string;
};

/** `model` is the AI that really answered. */
type Answer<S extends z.ZodType> = { value: z.infer<S>; sources: Source[]; model: string };

/** The usual number of rounds for looking things up. */
const LOOKUPS = 2;
/**
 * The others wait while one thinks, so it shouldn't brood over a remark. Not
 * every AI lets us ask for that. One that doesn't is remembered here.
 */
const BRIEFLY = { output_config: { effort: "low" } } as const;
const unhurried = new Set<string>();
/** Tries after that, if its answer doesn't fit. */
const MAX_REPAIRS = 2;
const ANSWER = "answer";

/** Asks one question. If the AI that someone picked can't answer, the usual one does. */
export async function ask<S extends z.ZodType>(
  question: Question<S>,
): Promise<Answer<S>> {
  const [usual] = models();
  const { model = usual.id } = question;
  try {
    return await askOne(question, model);
  } catch (error) {
    if (model === usual.id || isOutOfCredit(error)) throw error;
    console.error(`${model} gave no answer`, error);
    return askOne(question, usual.id);
  }
}

/**
 * Asks one question, lets the AI look things up, and returns what fits `schema`.
 * It answers by calling a tool, because every model can do that, while each
 * maker has its own way to promise a format.
 */
async function askOne<S extends z.ZodType>(
  question: Question<S>,
  model: string,
): Promise<Answer<S>> {
  const { schema, system, prompt, tools = [], lookups: rounds = LOOKUPS } = question;
  const { client, extra } = await connect();
  const sources = new Map<string, Source>();
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
  const lookups: Anthropic.ToolUnion[] = tools.map(({ name, description, asks }) => ({
    name,
    description,
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: asks } },
      required: ["query"],
    },
  }));
  const answering: Anthropic.ToolUnion = {
    name: ANSWER,
    description: "Gives your final answer. Call it once, when you are ready.",
    input_schema: z.toJSONSchema(schema, { target: "draft-7" }) as Anthropic.Tool.InputSchema,
  };

  for (let turn = 0; turn <= rounds + MAX_REPAIRS; turn++) {
    const body = {
      ...extra,
      model,
      max_tokens: 6000,
      system: `${system}\n\nAlways finish by calling the tool "${ANSWER}". Nobody reads any other text.`,
      messages,
      tools: turn < rounds ? [...lookups, answering] : [answering],
    };
    const reply = await client.messages
      .create(unhurried.has(model) ? body : { ...body, ...BRIEFLY })
      .catch((error: { status?: number }) => {
        if (error.status !== 400 || unhurried.has(model)) throw error;
        unhurried.add(model);
        return client.messages.create(body);
      });
    const calls = reply.content.filter((block) => block.type === "tool_use");
    const final = calls.find((call) => call.name === ANSWER);
    const answered = final && schema.safeParse(final.input);
    // An answer that comes along with a lookup was written before its result was known.
    const isEarly = calls.length > 1 && calls.some((call) => tools.some((t) => t.name === call.name));
    if (answered?.success && !isEarly) {
      return { value: answered.data, sources: [...sources.values()], model };
    }

    messages.push({ role: "assistant", content: reply.content });
    messages.push({
      role: "user",
      content:
        calls.length === 0
          ? `Now call the tool "${ANSWER}".`
          : await Promise.all(
              calls.map((call) =>
                call === final
                  ? failed(
                      call,
                      answered?.error
                        ? `This doesn't fit: ${z.prettifyError(answered.error)}`
                        : "Too early. Read what you looked up first, then answer.",
                    )
                  : lookUp(call, tools, sources),
              ),
            ),
    });
  }
  throw new Error("The AI gave no usable answer");
}

const failed = (call: Anthropic.ToolUseBlock, why: string): Anthropic.ToolResultBlockParam => ({
  type: "tool_result",
  tool_use_id: call.id,
  content: why,
  is_error: true,
});

async function lookUp(
  call: Anthropic.ToolUseBlock,
  tools: Tool[],
  sources: Map<string, Source>,
): Promise<Anthropic.ToolResultBlockParam> {
  const { query } = call.input as { query?: string };
  try {
    const tool = tools.find((t) => t.name === call.name);
    if (!tool || !query) return failed(call, "There is no such lookup.");
    const found = await tool.run(query);
    for (const { url, title } of Array.isArray(found) ? found : []) {
      if (url) sources.set(url, { url, title });
    }
    return { type: "tool_result", tool_use_id: call.id, content: JSON.stringify(found) };
  } catch (error) {
    return failed(call, `That didn't work: ${(error as Error).message}`);
  }
}

/** Dollars left on the prepaid plan, or null if Seabe doesn't run on one or can't tell. */
export async function creditLeft(): Promise<number | null> {
  const { ANTHROPIC_API_KEY, AI_GATEWAY_API_KEY, SEABE_PROVIDER } = process.env;
  if (ANTHROPIC_API_KEY || SEABE_PROVIDER !== "token-pass") return null;
  try {
    const key = AI_GATEWAY_API_KEY || (await getVercelOidcToken());
    const reply = await fetch("https://ai-gateway.vercel.sh/v1/credits", {
      headers: { authorization: `Bearer ${key}` },
      cache: "no-store",
    });
    const { token_pass } = (await reply.json()) as { token_pass?: { remaining: string | null } };
    return token_pass?.remaining ? Number(token_pass.remaining) : null;
  } catch (error) {
    console.error("The plan's balance can't be read", error);
    return null;
  }
}

/** Whether the AI account ran out of credit, which no retry will fix. */
export const isOutOfCredit = (error: unknown) =>
  (error as { status?: number } | null)?.status === 402;
