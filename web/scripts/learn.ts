export {};
/**
 * Teaches the app a few shops for everyone. Each is investigated like any
 * other, and only kept if the agent proves it.
 */
import { writeFileSync } from "node:fs";
process.loadEnvFile(".env.local");
const { investigate } = await import("../src/lib/investigator");
const { shopKey } = await import("../src/lib/memory");

const known: Record<string, unknown> = {};
for (const shop of ["Chicken Inn", "Pizza Inn", "TV Sales and Home"]) {
  const finding = await investigate(shop);
  console.log(shop, finding.verdict, finding.ticker);
  if (finding.verdict === "sure") known[shopKey(shop)] = finding;
}
writeFileSync("src/known-shops.json", JSON.stringify(known, null, 2) + "\n");
