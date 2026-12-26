/**
 * Tries the agent on apps nobody prepared. Spends AI money, but nothing on any
 * blockchain. Give names as "name" or "name | store id" to try your own, and
 * set MODEL to compare models.
 */
export {};
process.loadEnvFile(".env.local");
const { investigate } = await import("../src/lib/investigator");

const given = process.argv.slice(2);
const apps = given.length
  ? given
  : ["WhatsApp", "Twitch", "Telegram", "TikTok", "ChatGPT", "Signal", "Shazam", "KakaoTalk",
     "Kwai", "Opera Mini", "Boomplay", "Calculator"];

async function look(line: string) {
  const [app, storeId] = line.split("|").map((s) => s.trim());
  const from = Date.now();
  const f = await investigate({ app, storeId });
  const seconds = Math.round((Date.now() - from) / 1000);
  return [
    `\n${line}  [${seconds}s, ${f.evidence.length} pages]`,
    `  ${f.verdict}: ${f.chain.join(" > ")}; trades: ${f.tradesIn}`,
    `  can buy: ${f.share?.name ?? "no"}; parts: ${f.partOwners.map((p) => `${p.share.name} ${p.holds}`).join(", ") || "none"}; guesses: ${f.guesses.map((g) => g.name).join(", ") || "none"}`,
    `  ${f.reason}`,
  ].join("\n");
}

// Four at a time, so that one slow search doesn't hold up the rest.
await Promise.all(
  [0, 1, 2, 3].map(async (lane) => {
    for (let i = lane; i < apps.length; i += 4) {
      console.log(await look(apps[i]).catch((e: Error) => `\n${apps[i]}\n  FAILED: ${e.message}`));
    }
  }),
);
