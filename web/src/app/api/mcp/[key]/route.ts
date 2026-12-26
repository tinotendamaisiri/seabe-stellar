import { z } from "zod";
import { openKey } from "@/lib/keys";
import { slowDown, tooMany } from "@/lib/limit";
import { countChat } from "@/lib/tally";
import { isRecent, isTodaySomewhere } from "@/lib/usage";

export const maxDuration = 120;

/**
 * A connector for Claude and other assistants, over MCP. It lets an assistant
 * count the chat it is in. Like every source it only reports: it can't look at
 * the pot, the shares or the family. The key is in the address, because that is
 * the only thing people can paste into a connector's settings.
 *
 * It needs no session and sends no events, so plain JSON answers are enough:
 * https://modelcontextprotocol.io/specification/2025-06-18/basic/transports
 */
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];

const Count = z.object({
  tokens: z.number().int().min(1).max(1_000_000),
  date: z.iso.date().refine(isTodaySomewhere),
});

const TOOL = {
  name: "count_this_chat",
  title: "Count this chat in Seabe",
  description:
    "Adds this chat's AI tokens to the user's day in Seabe, where a family turns the tokens it " +
    "uses into shares. Use it when the user asks to count this chat. Estimate the tokens of the " +
    "user's messages and your answers since the last time you counted this chat, or since its " +
    "start: about four characters of English make one token. Sends only the number and the date, " +
    "never what was said. Tell the user that the number is an estimate.",
  inputSchema: {
    type: "object",
    properties: {
      tokens: { type: "integer", minimum: 1, description: "Tokens that weren't counted yet." },
      date: { type: "string", format: "date", description: "Today's date where the user is, YYYY-MM-DD." },
    },
    required: ["tokens", "date"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
};

const Message = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const key = await openKey((await params).key);
  if (key?.kind !== "source") return Response.json({ error: "This key doesn’t work." }, { status: 404 });
  if (await tooMany("mcp", 120, 15)) return slowDown();
  const message = Message.safeParse(await request.json().catch(() => null));
  if (!message.success) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Not a message" } }, { status: 400 });
  }
  const { id, method, params: given = {} } = message.data;
  // Notifications and answers need no reply.
  if (id === undefined || !method) return new Response(null, { status: 202 });
  const reply = (result: unknown) => Response.json({ jsonrpc: "2.0", id, result });
  const refuse = (code: number, text: string) =>
    Response.json({ jsonrpc: "2.0", id, error: { code, message: text } });

  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: VERSIONS.find((v) => v === given.protocolVersion) ?? VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "seabe", title: "Seabe", version: "1.0.0" },
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: [TOOL] });
    case "tools/call": {
      if (given.name !== TOOL.name) return refuse(-32602, "There is no such tool.");
      const say = (text: string, isError = false) => reply({ content: [{ type: "text", text }], isError });
      const count = Count.safeParse(given.arguments);
      if (!count.success || !isRecent(count.data.date, count.data.date)) {
        return say("Give the number of tokens and today's date.", true);
      }
      try {
        await countChat(key, count.data.date, count.data.tokens);
        return say(`Seabe counted about ${count.data.tokens} tokens for this chat.`);
      } catch (error) {
        console.error(error);
        return say("Seabe couldn't count this right now. Nothing was added.", true);
      }
    }
    default:
      return refuse(-32601, "Seabe doesn't do that.");
  }
}

/** We never start a conversation ourselves. */
export const GET = () => new Response(null, { status: 405, headers: { allow: "POST" } });
