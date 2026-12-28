import assert from "node:assert/strict";
import { test } from "node:test";
import { Account, Asset, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import deployment from "../deployment.json";
import { approveLeaving, DOLLAR, takenBy, TIP_DOLLAR } from "./leaving";
import { NETWORK } from "./network";

const me = Keypair.random();
const to = Keypair.random().publicKey();
const thief = Keypair.random().publicKey();
const pay = (destination: string, asset: Asset, amount: string, source?: string) =>
  Operation.payment({ destination, asset, amount, source });
function write(...operations: ReturnType<typeof pay>[]) {
  const builder = new TransactionBuilder(new Account(me.publicKey(), "1"), { fee: "100", networkPassphrase: NETWORK }).setTimeout(60);
  for (const operation of operations) builder.addOperation(operation);
  return builder.build();
}
const { broker } = deployment;

test("dollars that go straight to the wallet are what they seem", () => {
  assert.equal(takenBy(write(pay(to, DOLLAR, "1.5")), to), 15_000_000n);
});

test("tip dollars leave only against as many of Circle's for the wallet", () => {
  const out = pay(broker, TIP_DOLLAR, "2");
  assert.equal(takenBy(write(out, pay(to, DOLLAR, "2", broker)), to), 20_000_000n);
  assert.equal(takenBy(write(out), to), null);
  assert.equal(takenBy(write(out, pay(to, DOLLAR, "1", broker)), to), null);
});

test("no other wallet, asset or kind of operation gets a signature", () => {
  assert.equal(takenBy(write(pay(thief, DOLLAR, "1")), to), null);
  assert.equal(takenBy(write(pay(to, TIP_DOLLAR, "1")), to), null);
  assert.equal(takenBy(write(pay(to, DOLLAR, "1"), Operation.accountMerge({ destination: thief })), to), null);
});

test("the device signs only the amount that was typed", async () => {
  const transaction = write(pay(to, DOLLAR, "3")).toXDR();
  const leaving = { ticket: "", transaction, parts: [] };
  await assert.rejects(approveLeaving(me, { to, dollars: 2 }, leaving));
  await assert.rejects(approveLeaving(Keypair.random(), { to, dollars: 3 }, leaving));
  const { signature } = await approveLeaving(me, { to, dollars: 3 }, leaving);
  assert.ok(signature);
});
