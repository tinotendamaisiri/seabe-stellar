/** Gets a fresh clone ready: contracts that obey this computer's test keys, and an AI to think with. */
import { Keypair } from "@stellar/stellar-sdk";
import deployment from "../src/deployment.json";

process.loadEnvFile(".env.local");

const broker = Keypair.fromSecret(process.env.BROKER_SECRET!).publicKey();
if (deployment.broker === broker) {
  console.log(`Using the contract ${deployment.seabe}.`);
} else {
  console.log("Putting your own contracts on Stellar's test network…");
  await import("./deploy");
}

if (!process.env.AI_GATEWAY_API_KEY && !process.env.ANTHROPIC_API_KEY) {
  console.error(
    "\nThe agents need an AI to think with. Add one of these lines to web/.env.local and run this again:\n" +
      "  ANTHROPIC_API_KEY=…    from https://platform.claude.com\n" +
      "  AI_GATEWAY_API_KEY=…   from https://vercel.com/ai-gateway\n",
  );
  process.exit(1);
}
