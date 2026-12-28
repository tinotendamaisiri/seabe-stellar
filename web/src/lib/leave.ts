import { randomBytes } from "node:crypto";
import { Operation, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { type Abi, type Hex, parseAbi, parseSignature, toHex } from "viem";
import deployment from "../deployment.json";
import { handIn, keyFor, read } from "./chain";
import type { ChainId } from "./chains";
import { CHAINS } from "./chains";
import { BadRequest } from "./errors";
import { explorerTx } from "./explorer";
import { landSurely } from "./journey";
import { DOLLAR, type Leaving, type Left, senders, TIP_DOLLAR } from "./leaving";
import { dayName, recallList, save } from "./locker";
import { cents, fromUsd, showUsd } from "./money";
import { NETWORK, server } from "./network";
import { freshAbroad, legs, readAbroad } from "./purse";
import { pay, settled } from "./route";
import { lock, unlock } from "./secrets";
import { readDiaries, type Worker } from "./workers";

/**
 * Sends someone's money to another wallet on Stellar. Whichever chain it is on,
 * it goes from their account to that wallet: they sign it on their device, and
 * we only hand it in and pay the network fees.
 */
type Plan = Omit<Leaving, "ticket"> & {
  owner: string;
  to: string;
  dollars: number;
  /** How much of it the broker exchanges. */
  exchanged: number;
};
type Out = { at: string; dollars: number; exchanged: number };

/**
 * No other wallet knows our own test dollar, so the broker exchanges it for
 * Circle's, one for one. Its stock is small, and everybody shares it.
 */
const EXCHANGE_A_DAY = 10;
const BROKER_KEEPS = 1;
/** How long a signature stays good. */
const SIGN_SECONDS = 600;

const SEND = parseAbi(["function send(address,uint256,uint256,string,bytes32,uint8,bytes32,bytes32)"]) as Abi;
const heldBy = (token: string, id: string) => read<bigint>(token, "balance", { id }).then(fromUsd);
const six = (dollars: number) => Math.round(dollars * 1e6) / 1e6;

/** How much the broker can still exchange for this person today. */
async function exchangeLeft(owner: string): Promise<number> {
  const [outs, stock] = await Promise.all([
    recallList<Out>("outs", owner),
    heldBy(deployment.usdc, keyFor("broker").publicKey()),
  ]);
  const today = outs.filter(({ at }) => at.startsWith(dayName(0))).reduce((sum, { exchanged }) => sum + exchanged, 0);
  return Math.max(0, Math.min(EXCHANGE_A_DAY - today, stock - BROKER_KEEPS));
}

/** Works out where the money comes from, and what its owner has to sign for that. */
export async function planLeaving(worker: Worker, to: string, dollars: number): Promise<Leaving> {
  const { address: owner } = worker;
  if (to === owner) throw new BadRequest("That’s your own Seabe account. Enter another wallet.");
  const [purse, home, isReady] = await Promise.all([
    readAbroad(worker),
    heldBy(deployment.token, owner),
    heldBy(deployment.usdc, to).then(() => true, () => false),
  ]);
  if (dollars > cents(purse.total + home)) throw new BadRequest("You don’t have that much in your account.");
  if (!isReady) throw new BadRequest("That wallet can’t take dollars yet. Add USDC on Stellar’s test network to it, then try again.");

  const abroad = Math.min(dollars, purse.total);
  const exchanged = six(dollars - abroad);
  if (exchanged > 0) {
    const left = await exchangeLeft(owner);
    if (exchanged > left) throw new BadRequest(`You can send up to ${showUsd(cents(purse.total + left))} right now.`);
  }
  const parts = legs(abroad, purse).map(({ id, dollars }) => ({
    id,
    amount: String(Math.round(dollars * 1e6)),
    until: String(Math.floor(Date.now() / 1000) + SIGN_SECONDS),
    salt: toHex(randomBytes(32)),
  }));
  const here = six(abroad - parts.reduce((sum, { amount }) => sum + Number(amount) / 1e6, 0));
  const plan: Plan = { owner, to, dollars, exchanged, parts };
  if (here > 0 || exchanged > 0) plan.transaction = await write(plan, here);
  const { transaction } = plan;
  return { ticket: lock(plan).toString("base64url"), ...(transaction && { transaction }), parts };
}

/** What leaves the account on Stellar, all of it or nothing. */
async function write({ owner, to, exchanged }: Plan, here: number): Promise<string> {
  const { broker } = deployment;
  const tx = new TransactionBuilder(await server.getAccount(owner), { fee: "100", networkPassphrase: NETWORK }).setTimeout(SIGN_SECONDS);
  if (here > 0) tx.addOperation(Operation.payment({ destination: to, asset: DOLLAR, amount: here.toFixed(6) }));
  if (exchanged > 0) {
    const amount = exchanged.toFixed(6);
    tx.addOperation(Operation.payment({ destination: broker, asset: TIP_DOLLAR, amount }));
    tx.addOperation(Operation.payment({ source: broker, destination: to, asset: DOLLAR, amount }));
  }
  return tx.build().toXDR();
}

/** Hands in what the owner signed. The plan was locked by us, so it is the one we made. */
export async function leave(
  worker: Worker,
  ticket: string,
  { signature, signatures }: { signature?: string; signatures: Hex[] },
): Promise<Left> {
  const plan = unlock<Plan>(Buffer.from(ticket, "base64url"));
  if (plan?.owner !== worker.address || signatures.length !== plan.parts.length) {
    throw new BadRequest("That isn’t yours to send.", 403);
  }
  const { owner, dollars, exchanged, parts, transaction } = plan;
  const [purse, diaries] = await Promise.all([readAbroad(worker), readDiaries([worker])]);
  const links: string[] = [];
  if (transaction) {
    const tx = new Transaction(transaction, NETWORK);
    if (!signature) throw new BadRequest("That isn’t signed.");
    // It refuses a signature that isn't the owner's.
    tx.addSignature(owner, signature);
    if (exchanged > 0) tx.sign(keyFor("broker"));
    links.push(explorerTx((await handIn(tx)).hash));
  }
  const sent = await Promise.all(parts.map(async (part, i) => ({ id: part.id, hash: await burn(worker, plan, i, signatures[i]) })));

  const diary = diaries.get(owner)!;
  const rest = Math.max(0, purse.total - (dollars - exchanged));
  // What is left counts as new tips first, as far as there were any.
  const kept = Math.max(0, rest - Math.min(rest, freshAbroad(purse, diary)));
  await save(
    [{ kind: "diary", about: owner, value: { ...diary, kept } }],
    [
      { kind: "outs", about: owner, value: { at: new Date().toISOString(), dollars, exchanged } satisfies Out },
      ...sent.map((value) => ({ kind: "landings" as const, about: dayName(0), value })),
    ],
  );
  const landed = await Promise.all(sent.map(({ id, hash }) => landSurely(id, hash, 180).catch(() => null)));
  for (const one of landed) if (one) links.push(explorerTx(one.hash));
  return { dollars, links, isComing: landed.includes(null) };
}

/** Our contract takes the dollars only with their owner's signature, and has Circle make them again in the wallet. */
async function burn({ abroad }: Worker, { to, parts }: Plan, index: number, signature: Hex): Promise<Hex> {
  const { id, amount, until, salt } = parts[index];
  const { r, s, yParity } = parseSignature(signature);
  const args = [abroad!.address, BigInt(amount), BigInt(until), to, salt, 27 + yParity, r, s];
  const hash = await pay(id, { address: senders[id]!, abi: SEND, functionName: "send", args });
  const { status } = await settled(id, hash);
  if (status !== "success") throw new Error(`${CHAINS[id].name}: ${hash} failed`);
  return hash;
}

/** Finishes what a server of ours didn't. Circle lets each payment arrive only once. */
export async function landAgain(): Promise<void> {
  const last = (await recallList<{ id: ChainId; hash: Hex }>("landings", dayName(0))).slice(-2);
  await Promise.all(last.map(({ id, hash }) => landSurely(id, hash, 1).catch(() => null)));
}
