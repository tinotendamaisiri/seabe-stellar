/** The Harare broker's first report: real closing prices, made-up holdings. */
process.loadEnvFile(".env.local");
import { HARARE_PRICES } from "../src/lib/shelf";
const { SHARE_UNIT, usd, write } = await import("../src/lib/chain");

for (const [ticker, { price }] of Object.entries(HARARE_PRICES)) {
  const held = BigInt(100_000 * SHARE_UNIT);
  const { hash } = await write("broker", "report_holdings", { ticker, price: usd(price), held });
  console.log(ticker, price, hash);
}
