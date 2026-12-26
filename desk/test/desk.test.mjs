import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { concat, createTestClient, http, pad, publicActions, stringToHex, toHex, walletActions } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";

const require = createRequire(import.meta.url);
const load = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const Desk = load("../../web/src/desk.json");
const Fake = load("../out/FakeCircle.json");

const PORT = 8546;
const POT = pad("0x5ea8e0", { size: 32 });
const FORWARDER = pad("0xf0", { size: 32 });
const MOM = `G${"M".repeat(55)}`;
const DEPOSIT = `C${"D".repeat(55)}`;
const NKE = stringToHex("NKE", { size: 32 });
const RECEIPT = pad("0xabc", { size: 32 });
const USD = 1_000_000n;
const SHARE = 1_000_000n;

// The first two accounts every fresh local test chain comes with.
const [broker, stranger] = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
].map((key) => privateKeyToAccount(key));

const chain = createTestClient({
  chain: foundry,
  mode: "anvil",
  transport: http(`http://127.0.0.1:${PORT}`),
})
  .extend(publicActions)
  .extend(walletActions);

let node, desk, circle, nonce;

const deploy = async ({ abi, bytecode }, args = []) => {
  const hash = await chain.deployContract({ abi, bytecode, args, account: broker });
  return (await chain.waitForTransactionReceipt({ hash })).contractAddress;
};
const call = async (account, functionName, args) => {
  const { request, result } = await chain.simulateContract({ address: desk, abi: Desk.abi, functionName, args, account });
  await chain.waitForTransactionReceipt({ hash: await chain.writeContract(request) });
  return result;
};
const look = (address, abi, functionName, args = []) => chain.readContract({ address, abi, functionName, args });
const holding = async () => {
  const [which, shares] = await look(desk, Desk.abi, "portfolio", [MOM]);
  assert.deepEqual(which, shares.length ? [NKE] : []);
  return shares[0] ?? 0n;
};
const cash = (who) => look(circle, Fake.abi, "balanceOf", [who]);

/** A CCTP message as Circle would sign it, with the pot's order inside. */
function transfer({ amount = 2n * USD, minShares = 1n, sender = POT, domain = 27 } = {}) {
  const word = (value) => pad(typeof value === "bigint" ? toHex(value) : value, { size: 32 });
  const four = (n) => toHex(n, { size: 4 });
  const header = [four(1), four(domain), four(26), word(nonce++), word("0x01"), word("0x02"), word(desk), four(2000), four(2000)];
  const body = [four(1), word("0x03"), word(desk), word(amount), word(sender), word(0n), word(0n), word(0n)];
  const order = [stringToHex(MOM), NKE, toHex(minShares, { size: 16 }), RECEIPT, stringToHex(DEPOSIT)];
  return concat([...header, ...body, ...order]);
}
const SIGNED = stringToHex("signed");
const settle = (message, signature = SIGNED) => call(stranger, "settle", [message, signature]);

before(async () => {
  const program = `@foundry-rs/anvil-${process.platform}-${process.arch.replace("x64", "amd64")}`;
  const anvil = join(dirname(require.resolve(`${program}/package.json`)), "bin", "anvil");
  node = spawn(anvil, ["--port", String(PORT), "--silent"], { stdio: "inherit" });
  for (let i = 0; i < 100; i++) {
    if (await chain.getBlockNumber().then(() => true, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("The local test chain did not start");
});
after(() => node.kill());

/** A broker holding 10 Nike shares at $65. */
beforeEach(async () => {
  nonce = 1n;
  circle = await deploy(Fake);
  desk = await deploy(Desk, [circle, circle, circle, broker.address, POT, FORWARDER]);
  await call(broker, "reportHoldings", [NKE, 65n * USD, 10n * SHARE]);
});

test("an order from the pot becomes shares, whoever delivers it", async () => {
  assert.equal(await settle(transfer()), 30_769n); // $2 of a $65 share
  assert.equal(await holding(), 30_769n);
  assert.equal(await cash(broker.address), 2n * USD);
  assert.equal(await cash(desk), 0n);
  assert.deepEqual(await look(desk, Desk.abi, "outcomes", [RECEIPT]), [2n * USD, 30_769n]);
});

test("buying the same company again adds to it", async () => {
  await settle(transfer());
  await settle(transfer());
  assert.equal(await holding(), 61_538n);
  assert.deepEqual(await look(desk, Desk.abi, "companies"), [NKE]);
});

test("the same transfer can't be used twice", async () => {
  const message = transfer();
  await settle(message);
  await assert.rejects(settle(message), /already received/);
  assert.equal(await holding(), 30_769n);
});

test("orders that aren't from the pot, or aren't signed by Circle, are refused", async () => {
  await assert.rejects(settle(transfer({ sender: pad("0xbad", { size: 32 }) })), /NotFromThePot/);
  await assert.rejects(settle(transfer({ domain: 0 })), /NotFromThePot/);
  await assert.rejects(settle(`${transfer()}00`), /NotFromThePot/);
  await assert.rejects(settle(transfer(), "0x"), /bad signature/);
  assert.equal(await holding(), 0n);
});

async function assertSentBack(message, amount = 2n * USD) {
  assert.equal(await settle(message), 0n);
  assert.equal(await holding(), 0n);
  assert.equal(await cash(desk), 0n);
  assert.equal(await cash(broker.address), 0n);
  assert.deepEqual(await look(desk, Desk.abi, "outcomes", [RECEIPT]), [amount, 0n]);
  assert.equal(await look(circle, Fake.abi, "returned"), amount);
  assert.equal(await look(circle, Fake.abi, "returnedTo"), FORWARDER);
  const hook = concat([toHex(0, { size: 28 }), toHex(56, { size: 4 }), stringToHex(DEPOSIT)]);
  assert.equal(await look(circle, Fake.abi, "returnedHook"), hook);
}

test("a price jump sends the dollars back to the pot", async () => {
  const message = transfer({ minShares: 30_000n });
  await call(broker, "reportHoldings", [NKE, 80n * USD, 10n * SHARE]);
  await assertSentBack(message);
});

test("a broker without enough shares sends the dollars back", async () => {
  await call(broker, "reportHoldings", [NKE, 65n * USD, 30_768n]);
  await assertSentBack(transfer());
});

test("an old price sends the dollars back", async () => {
  await chain.increaseTime({ seconds: 7 * 86_400 + 60 });
  await chain.mine({ blocks: 1 });
  await assertSentBack(transfer());
});

test("only the broker can report, and a shortfall shows at once", async () => {
  await assert.rejects(call(stranger, "reportHoldings", [NKE, USD, SHARE]), /NotTheBroker/);
  await assert.rejects(call(broker, "reportHoldings", [NKE, 0n, SHARE]), /InvalidAmount/);
  await settle(transfer());
  assert.equal(await look(desk, Desk.abi, "isBacked", [NKE]), true);
  await call(broker, "reportHoldings", [NKE, 65n * USD, 30_768n]);
  assert.equal(await look(desk, Desk.abi, "isBacked", [NKE]), false);
});
