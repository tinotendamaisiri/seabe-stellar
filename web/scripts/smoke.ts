/** Walks the deployed contract through one day of use and every refusal. */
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
  members: [member],
  token: deployment.token,
  rule: {
    rates: new Map([["SCREEN", { price: usd(0.3), per: 60, daily_max: 120n }]]),
    period_cap: usd(5),
    split: new Map([
      ["HARARE", 10_000],
      ["WORLD", 0],
    ]),
  },
  deposit: usd(20),
});
console.log("plan", plan.value, explorerTx(plan.hash));

const id = plan.value;
const use = (day: Buffer, units: number, ticker = "SMOKE", who = member, kind = "SCREEN") => ({
  member: who,
  kind,
  day,
  units: BigInt(units),
  ticker,
  evidence,
  min_shares: 1n,
});
const buy = (...args: Parameters<typeof use>) =>
  write<{ amount: bigint; shares: bigint }>("agent", "invest", { id, usage: use(...args) });
const refused = async (code: string, run: () => Promise<unknown>) => {
  const got = await run().then(
    () => "accepted",
    (e) => (e instanceof ContractRefusal ? e.code : `unexpected: ${e.message}`),
  );
  console.log(got === code ? "ok  " : "FAIL", code, got === code ? "" : `got ${got}`);
  if (got !== code) process.exitCode = 1;
};

const day = randomBytes(32);
const another = () => randomBytes(32);
const bought = await buy(day, 60);
console.log("invested", bought.value, explorerTx(bought.hash));
await refused("AlreadyCounted", () => buy(day, 60));
await buy(day, 120);
await refused("DailyMaxReached", () => buy(day, 240));
await refused("NotListed", () => buy(another(), 5, "NOPE"));
await refused("NotInFamily", () => buy(another(), 5, "SMOKE", Keypair.random().publicKey()));
await refused("NoRate", () => buy(another(), 5, "SMOKE", member, "TOKENS"));
await refused("CapReached", () =>
  write("agent", "invest_abroad", { id, market: "WORLD", usage: use(another(), 5) }),
);
await ensureAccount(member);
const setLimit = (dollars: number) =>
  write("sponsor", "set_member_cap", { id, member, cap: usd(dollars) }, { cosigner: mom });
await setLimit(0);
await refused("CapReached", () => buy(another(), 5));
await refused("NothingToCollect", () => write("agent", "collect", { id }));
await write("agent", "agent_pause", { id });
await refused("PlanPaused", () => buy(another(), 5));

const holding = await read<bigint>("get_holding", { member, ticker: "SMOKE" });
console.log("member owns", fromShares(holding), "shares");
const back = await write<bigint>("sponsor", "withdraw", { id });
console.log("sponsor took back", back.value, explorerTx(back.hash));
