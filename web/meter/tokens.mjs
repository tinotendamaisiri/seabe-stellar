import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const ccusage = join(
  dirname(createRequire(import.meta.url).resolve("ccusage/package.json")),
  "src/cli.js",
);

/**
 * What every AI tool on this computer used on one day, by tool and model, from
 * the logs these tools keep. Tokens that were read back from a cache are left
 * out: they are the same text again, and there can be millions of them.
 */
export async function tokensOn(date) {
  const day = date.replaceAll("-", "");
  const { stdout } = await run(
    process.execPath,
    [ccusage, "daily", "--json", "--offline", "--by-agent", "--no-cost", "--since", day, "--until", day],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  const { daily = [] } = JSON.parse(stdout.slice(stdout.search(/[[{]/)));
  return daily
    .flatMap(({ agents = [] }) => agents)
    .flatMap(({ agent, modelBreakdowns = [] }) =>
      modelBreakdowns.map((used) => ({
        app: agent[0].toUpperCase() + agent.slice(1),
        models: [used.modelName],
        tokens: used.inputTokens + used.outputTokens + used.cacheCreationTokens,
      })),
    )
    .filter(({ tokens }) => tokens > 0);
}
