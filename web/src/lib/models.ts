/** An AI that someone's agent can think with. */
export type Model = { id: string; name: string; maker: string };

/**
 * The first one is what an agent uses until its person picks another. These are
 * the ones that Vercel's Token Pass pays for: https://vercel.com/docs/ai-gateway/token-pass
 */
const GATEWAY: Model[] = [
  { id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", maker: "DeepSeek" },
  { id: "zai/glm-5.3-flash", name: "GLM 5.3 Flash", maker: "Z.ai" },
  { id: "zai/glm-5.4", name: "GLM 5.4", maker: "Z.ai" },
  { id: "moonshotai/kimi-k3.1-pro", name: "Kimi K3.1 Pro", maker: "Moonshot AI" },
];

/** For someone who runs Seabe with their own key from Anthropic. */
const ANTHROPIC: Model[] = [
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", maker: "Anthropic" },
  { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", maker: "Anthropic" },
  { id: "claude-opus-5-6", name: "Claude Opus 5.6", maker: "Anthropic" },
];

/** What agents can choose from here. SEABE_MODEL puts another one first. */
export function models(): Model[] {
  const { ANTHROPIC_API_KEY, SEABE_MODEL } = process.env;
  const list = ANTHROPIC_API_KEY ? ANTHROPIC : GATEWAY;
  if (!SEABE_MODEL) return list;
  const first = list.find(({ id }) => id === SEABE_MODEL) ?? { id: SEABE_MODEL, name: SEABE_MODEL, maker: "" };
  return [first, ...list.filter((model) => model !== first)];
}
