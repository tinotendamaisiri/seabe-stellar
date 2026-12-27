/** Makes funded test accounts and writes them to .env.local. Never changes keys that are there. */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";

const FILE = ".env.local";
const ACCOUNTS = ["DEPLOYER", "ISSUER", "SPONSOR", "BROKER", "AGENT"];

const current = existsSync(FILE) ? readFileSync(FILE, "utf8").trimEnd() : "";
const has = (name: string) => new RegExp(`^${name}=`, "m").test(current);
const added = await Promise.all(
  ACCOUNTS.map((role) => `${role}_SECRET`)
    .filter((name) => !has(name))
    .map(async (name) => {
      const pair = Keypair.random();
      const reply = await fetch(`https://friendbot.stellar.org?addr=${pair.publicKey()}`);
      if (!reply.ok) throw new Error(`Could not fund ${name}: ${reply.status}`);
      return `${name}=${pair.secret()}`;
    }),
);
if (!has("RECEIPT_KEY")) added.push(`RECEIPT_KEY=${randomBytes(32).toString("hex")}`);
if (added.length > 0) {
  writeFileSync(FILE, `${[current, ...added].filter(Boolean).join("\n")}\n`, { mode: 0o600 });
}
console.log(added.length > 0 ? `Added ${added.length} test keys to ${FILE}.` : "The keys are there.");
