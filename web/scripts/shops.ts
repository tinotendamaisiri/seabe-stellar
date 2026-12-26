/**
 * Tries the agent on shops nobody prepared, in countries the app has never
 * heard of. Spends AI money, but nothing on any blockchain. Give shops as
 * "name | place" to try your own.
 */
export {};
process.loadEnvFile(".env.local");
const { investigate } = await import("../src/lib/investigator");
const { worldQuote } = await import("../src/lib/shelf");

const given = process.argv.slice(2);
const shops = given.length
  ? given
  : [
      "Tim Hortons | Toronto",
      "Woolworths | Sydney",
      "Shoprite | Lekki, Lagos",
      "Carrefour | Mall of the Emirates, Dubai",
      "Tesco Express | London",
      "KFC | Shanghai",
      "Zara | Madrid",
      "7-Eleven | Tokyo",
      "Jollibee | Manila",
      "Lidl | Berlin",
      "Mama Nkechi Stores | Enugu",
      "Apple Store | Fifth Avenue",
    ];

async function look(line: string) {
  const [shop, place] = line.split("|").map((s) => s.trim());
  const from = Date.now();
  const f = await investigate({ shop, place });
  const seconds = Math.round((Date.now() - from) / 1000);
  const quote = f.share?.market === "WORLD" ? await worldQuote(f.share.id) : undefined;
  const named = (s: { name: string; exchange: string } | null) => s && `${s.name} (${s.exchange})`;
  return [
    `\n${line}  [${seconds}s, ${f.evidence.length} pages]`,
    `  ${f.verdict}: ${f.chain.join(" > ")}`,
    `  can buy: ${named(f.share)}${quote ? `, price ${quote.price ?? `none, opens ${quote.opensAt}`}` : ""}`,
    `  brand: ${named(f.brand)}; guesses: ${f.guesses.map(named).join(", ") || "none"}; trades: ${f.tradesIn}`,
    `  ${f.reason}`,
  ].join("\n");
}

// Four at a time, so that one slow search doesn't hold up the rest.
await Promise.all(
  [0, 1, 2, 3].map(async (lane) => {
    for (let i = lane; i < shops.length; i += 4) {
      console.log(await look(shops[i]).catch((e: Error) => `\n${shops[i]}\n  FAILED: ${e.message}`));
    }
  }),
);
