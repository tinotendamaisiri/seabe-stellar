/** Makes the test accounts, funds the Stellar ones, and writes .env.local. */
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";

if (existsSync(".env.local")) {
  console.error(".env.local already exists, so nothing was changed.");
  process.exit(1);
}
const lines = await Promise.all(
  ["DEPLOYER", "ISSUER", "SPONSOR", "BROKER", "AGENT"].map(async (name) => {
    const pair = Keypair.random();
    const reply = await fetch(`https://friendbot.stellar.org?addr=${pair.publicKey()}`);
    if (!reply.ok) throw new Error(`Could not fund ${name}: ${reply.status}`);
    return `${name}_SECRET=${pair.secret()}`;
  }),
);
const sponsorOnArc = generatePrivateKey();
lines.push(
  `SPONSOR_ARC_KEY=${sponsorOnArc}`,
  `AGENT_ARC_KEY=${generatePrivateKey()}`,
  `BROKER_ARC_KEY=${generatePrivateKey()}`,
);
lines.push(`RECEIPT_KEY=${randomBytes(32).toString("hex")}`, "AI_GATEWAY_API_KEY=");
writeFileSync(".env.local", `${lines.join("\n")}\n`, { mode: 0o600 });
console.log("Wrote .env.local. Add your AI_GATEWAY_API_KEY to it.");
console.log("To pay from another blockchain, get test USDC on Arc from https://faucet.circle.com for");
console.log(`${privateKeyToAddress(sponsorOnArc)}, then run "npm run arc".`);
