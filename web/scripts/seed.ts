/** The test broker's first report: real closing prices, made-up holdings. */
process.loadEnvFile(".env.local");
import { COMPANIES } from "../src/lib/companies";
const { SHARE_UNIT, usd, write } = await import("../src/lib/chain");

for (const [ticker, { price }] of Object.entries(COMPANIES)) {
  const held = BigInt(100_000 * SHARE_UNIT);
  const { hash } = await write("broker", "report_holdings", { ticker, price: usd(price), held });
  console.log(ticker, price, hash);
}
