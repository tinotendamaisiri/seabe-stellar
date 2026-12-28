import { StrKey } from "@stellar/stellar-sdk";
import { after } from "next/server";
import { type Address, erc20Abi, type Hex, pad, parseAbi, toHex } from "viem";
import deployment from "../deployment.json";
import route from "../route.json";
import { keyFor, read, write } from "./chain";
import { type ChainId, CHAINS, STELLAR_MESSENGER, TRANSMITTER } from "./chains";
import { relayer } from "./evm";
import { explorerAt, explorerTx } from "./explorer";
import { settleIn } from "./journey";
import { landAgain } from "./leave";
import { dayName, recallList, save } from "./locker";
import { fromUsd, usd } from "./money";
import { server } from "./network";
import { waiting } from "./purse";
import { dollarsOn, open, pay, settled, vouched } from "./route";
import { fromUnits, signedFor, toUnits } from "./terms";
import { tipOnStellar } from "./tips";
import { readWorkers, type Worker } from "./workers";

/**
 * A card company pays tips out in dollars on whichever chain it uses. Ours is a
 * stand-in with a stock of Circle's test dollars on Ethereum and Arc. A tip that
 * is too small to buy anything by itself, or too large for that stock, is paid
 * out on Stellar in our own test dollar.
 */
const LEAST = 1;
/** One person can't have more than this of the stock waiting for them. */
const MOST = 10;

/** Hands a tip to the workers, in even parts with the odd cent to the first, and returns where to see it. */
export async function payOut(addresses: string[], dollars: number): Promise<string> {
  const workers = await readWorkers(addresses);
  const total = Math.round(dollars * 100);
  const each = Math.floor(total / workers.length);
  const parts = workers.map((worker, i) => ({ worker, dollars: (i === 0 ? total - each * (workers.length - 1) : each) / 100 }));

  const urls: string[] = [];
  const here: typeof parts = [];
  for (const part of parts) {
    const url = await payAbroad(part.worker, part.dollars).catch((error) => {
      console.error(error);
      return null;
    });
    if (url) urls.push(url);
    else here.push(part);
  }
  const home = here.filter((part) => part.dollars > 0).map(({ worker, dollars }) => ({ worker: worker.address, dollars }));
  if (home.length > 0) urls.push(explorerTx(await tipOnStellar(home)));
  after(() => refill().catch(console.error));
  return urls[0];
}

/** Pays one worker on the first chain with enough in stock, or returns null. */
async function payAbroad(worker: Worker, dollars: number): Promise<string | null> {
  const { abroad } = worker;
  if (!abroad || dollars < LEAST) return null;
  const already = (await waiting(worker)).reduce((sum, one) => sum + one.dollars, 0);
  if (already + dollars > MOST) return null;
  for (const id of open.filter((id) => signedFor(id, abroad))) {
    // On Arc the network fees are paid in the same dollars.
    if ((await dollarsOn(id, relayer().address)) < dollars + (id === "arc" ? 0.1 : 0)) continue;
    const hash = await pay(id, { address: CHAINS[id].usdc, abi: erc20Abi, functionName: "transfer", args: [abroad.address, toUnits(dollars)] });
    const { status } = await settled(id, hash);
    if (status !== "success") throw new Error(`${id}: ${hash} failed`);
    await save([], [{ kind: "tips", about: worker.address, value: { dollars, at: new Date().toISOString() } }]);
    after(() => settleIn(worker, [id]).catch(console.error));
    return explorerAt(id, hash);
  }
  return null;
}

/** With less than this on Ethereum, dollars are brought back for the next tips. */
const LOW = 12;
/** What the dock on Stellar should be able to pay out. */
const DOCK = 5;
/** What the broker keeps to buy shares back. */
const RESERVE = 5;
/** Not worth a journey. */
const CRUMBS = 1;

const LANE = parseAbi(["function collect(address to, uint256 amount)"]);
const RECEIVE = parseAbi(["function receiveMessage(bytes,bytes)"]);

/**
 * Test dollars are scarce, so they go round. The broker sends what it earned
 * for shares back to Ethereum over CCTP, and the dollars locked in our lanes are
 * the ones that the dock has already paid out.
 */
export async function refill(): Promise<void> {
  const me = relayer().address;
  const broker = keyFor("broker").publicKey();
  const today = dayName(0);
  // One that a server didn't finish last time. Circle lets it arrive only once.
  const last = (await recallList<string>("returns", today)).at(-1);
  if (last) await comeBack(last, 1).catch(() => {});

  await landAgain().catch(console.error);

  for (const lane of Object.values(route.lanes) as Address[]) {
    const locked = await dollarsOn("sepolia", lane);
    if (locked >= CRUMBS) {
      await settled("sepolia", await pay("sepolia", { address: lane, abi: LANE, functionName: "collect", args: [me, toUnits(locked)] }));
    }
  }

  const heldBy = (id: string) => read<bigint>(deployment.usdc, "balance", { id }).then(fromUsd);
  const [stock, earned, docked] = await Promise.all([dollarsOn("sepolia", me), heldBy(broker), heldBy(deployment.dock)]);
  let spare = Math.floor(earned - RESERVE);
  const missing = Math.min(spare, Math.ceil(DOCK - docked));
  if (missing >= CRUMBS) {
    await write("broker", deployment.usdc, "transfer", { from: broker, to: deployment.dock, amount: usd(missing) });
    spare -= missing;
  }
  if (stock < LOW && spare >= CRUMBS) await sendBack(broker, spare, today);
}

/** Has Circle burn the broker's dollars on Stellar and make them again on Ethereum. */
async function sendBack(broker: string, dollars: number, day: string) {
  const amount = usd(dollars);
  const { sequence } = await server.getLatestLedger();
  await write("broker", deployment.usdc, "approve", { from: broker, spender: STELLAR_MESSENGER, amount, expiration_ledger: sequence + 500 });
  const { hash } = await write("broker", STELLAR_MESSENGER, "deposit_for_burn", {
    caller: broker,
    amount,
    destination_domain: CHAINS.sepolia.domain,
    mint_recipient: Buffer.from(pad(relayer().address).slice(2), "hex"),
    burn_token: deployment.usdc,
    destination_caller: Buffer.alloc(32),
    max_fee: amount / 500n,
    min_finality_threshold: 1000,
  });
  await save([], [{ kind: "returns", about: day, value: hash }]);
  await comeBack(hash, 90);
}

async function comeBack(hash: string, seconds: number) {
  const { message, attestation } = await vouched(27, hash, seconds);
  await settled("sepolia", await pay("sepolia", { address: TRANSMITTER, abi: RECEIVE, functionName: "receiveMessage", args: [message, attestation] }));
}
