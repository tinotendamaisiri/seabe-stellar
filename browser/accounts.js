/**
 * Reads how much someone chatted with an AI on one day, from their own account,
 * on the maker's own page where they are signed in. This covers every device
 * they chat on. It runs on that page, asks for what the page itself asks for,
 * and gives back a number. The chats and the sign-in stay where they are.
 *
 * These addresses aren't a promise from the makers, and can change. Then the
 * count from the screen still works. Which addresses to use was learned from
 * two projects under the MIT licence:
 * - https://github.com/agoramachina/claude-exporter
 * - https://github.com/yanmad27/ai-chat-exporter
 */
{
  const { tokensIn } = globalThis.seabeCount;
  const MOST_CHATS = 60;

  async function get(path, headers = {}) {
    const response = await fetch(path, { credentials: "same-origin", headers: { accept: "application/json", ...headers } });
    if (!response.ok) throw new Error(`The account answered ${response.status}.`);
    return response.json();
  }

  /** Chats that haven't changed since the last look needn't be opened again. */
  const opened = new Map();
  async function messagesOf(id, changed, open) {
    const last = opened.get(id);
    if (last?.changed === changed) return last.messages;
    // One at a time, no faster than a person would click.
    await new Promise((resolve) => setTimeout(resolve, 400));
    const messages = (await open()).map(({ at, text }) => ({ at, tokens: tokensIn(text) }));
    opened.set(id, { changed, messages });
    return messages;
  }

  /** The words in a message, without names of fields or files. */
  const wordsIn = (value) => {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.map(wordsIn).join("\n");
    if (!value || typeof value !== "object") return "";
    return wordsIn([value.text, value.thinking, value.input && Object.values(value.input)].filter(Boolean));
  };

  const ACCOUNTS = {
    "claude.ai": {
      app: "Claude",
      async messagesSince(since) {
        const organizations = await get("/api/organizations");
        const { uuid } = organizations.find((o) => o.capabilities?.includes("chat")) ?? organizations[0];
        const chats = await get(`/api/organizations/${uuid}/chat_conversations`);
        const recent = chats.filter((chat) => Date.parse(chat.updated_at) >= since).slice(0, MOST_CHATS);
        const all = [];
        for (const chat of recent) {
          const path = `/api/organizations/${uuid}/chat_conversations/${chat.uuid}?tree=True&rendering_mode=messages`;
          all.push(
            ...(await messagesOf(chat.uuid, chat.updated_at, async () =>
              (await get(path)).chat_messages.map((message) => ({
                at: Date.parse(message.created_at),
                text: wordsIn(message.content?.length ? message.content : message.text),
              })),
            )),
          );
        }
        return all;
      },
    },
    "chatgpt.com": {
      app: "ChatGPT",
      async messagesSince(since) {
        const { accessToken } = await get("/api/auth/session");
        if (!accessToken) throw new Error("Nobody is signed in here.");
        const headers = { authorization: `Bearer ${accessToken}` };
        const timeOf = (time) => (typeof time === "number" ? time * 1000 : Date.parse(time));
        const recent = [];
        for (let offset = 0; offset < MOST_CHATS; offset += 28) {
          const { items } = await get(`/backend-api/conversations?offset=${offset}&limit=28&order=updated`, headers);
          const fresh = items.filter((chat) => timeOf(chat.update_time) >= since);
          recent.push(...fresh);
          if (fresh.length < 28) break;
        }
        const all = [];
        for (const chat of recent) {
          const path = `/backend-api/conversation/${encodeURIComponent(chat.id)}`;
          all.push(
            ...(await messagesOf(chat.id, chat.update_time, async () =>
              Object.values((await get(path, headers)).mapping)
                .flatMap(({ message }) => message ?? [])
                .filter(({ author, create_time }) => create_time && ["user", "assistant"].includes(author.role))
                .map(({ content, create_time }) => ({
                  at: timeOf(create_time),
                  text: wordsIn(content.parts ?? content.text ?? ""),
                })),
            )),
          );
        }
        return all;
      },
    },
  };

  /**
   * The tokens of each day, for days that each begin at one of `starts` and the
   * last of which ends now: { app, tokens: [...] }, or null if we don't know
   * how to read this site.
   */
  globalThis.seabeAccount = async (starts) => {
    const account = ACCOUNTS[location.hostname];
    if (!account) return null;
    const messages = await account.messagesSince(starts[0]);
    const tokens = starts.map((start, i) =>
      messages
        .filter(({ at }) => at >= start && at < (starts[i + 1] ?? Number.POSITIVE_INFINITY))
        .reduce((sum, message) => sum + message.tokens, 0),
    );
    return { app: account.app, tokens };
  };
}
