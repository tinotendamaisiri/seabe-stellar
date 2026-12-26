/** Walks the deployed contract through one purchase and every refusal. */
import { randomBytes } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
process.loadEnvFile(".env.local");
const { ContractRefusal, ensureAccount, explorerTx, fromShares, read, SHARE_UNIT, usd, write } = await import(
  "../src/lib/chain"
);
import deployment from "../src/deployment.json";

const shares = (n: number) => BigInt(n * SHARE_UNIT);
const mom = Keypair.random();
const member = mom.publicKey();
const evidence = randomBytes(32);

const reported = await write("broker", "report_holdings", {
  ticker: "SMOKE",
  price: usd(0.55),
  held: shares(1000),
});
console.log("broker report", explorerTx(reported.hash));

const plan = await write<number>("sponsor", "create_plan", {
  sponsor: deployment.sponsor,
  member,
  token: deployment.token,
  rule: { match_bps: 200, period_cap: usd(5), max_purchase: usd(100) },
  deposit: usd(20),
});
console.log("plan", plan.value, explorerTx(plan.hash));

const id = plan.value;
const buy = (receipt: Buffer, dollars: number, ticker = "SMOKE") =>
  write<{ amount: bigint; shares: bigint }>("agent", "invest", {
    id,
    receipt,
    purchase: usd(dollars),
    ticker,
    evidence,
    min_shares: 1n,
  });
const refused = async (code: string, run: () => Promise<unknown>) => {
  const got = await run().then(
    () => "accepted",
    (e) => (e instanceof ContractRefusal ? e.code : `unexpected: ${e.message}`),
  );
  console.log(got === code ? "ok  " : "FAIL", code, got === code ? "" : `got ${got}`);
  if (got !== code) process.exitCode = 1;
};

const receipt = randomBytes(32);
const bought = await buy(receipt, 5);
console.log("invested", bought.value, explorerTx(bought.hash));
await refused("ReceiptUsed", () => buy(receipt, 5));
await refused("PurchaseTooLarge", () => buy(randomBytes(32), 1_000_000));
await refused("NotListed", () => buy(randomBytes(32), 5, "NOPE"));
await ensureAccount(member);
const setLimit = (dollars: number) =>
  write("sponsor", "set_member_cap", { id, cap: usd(dollars) }, { cosigner: mom });
await setLimit(0);
await refused("CapReached", () => buy(randomBytes(32), 5));
await refused("NothingToCollect", () => write("agent", "collect", { id }));
await write("agent", "agent_pause", { id });
await refused("PlanPaused", () => buy(randomBytes(32), 5));

const holding = await read<bigint>("get_holding", { member, ticker: "SMOKE" });
console.log("member owns", fromShares(holding), "shares");
const back = await write<bigint>("sponsor", "withdraw", { id });
console.log("sponsor took back", back.value, explorerTx(back.hash));
