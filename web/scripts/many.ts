/**
 * Seabe with many people at once: opens accounts for workers all over the world
 * the way a person's own device does, gives them test dollars on other chains,
 * and ends their day. Their agents decide, the dollars move, and they buy.
 * We make and fund these accounts ourselves.
 *
 *   npx tsx scripts/many.ts join 0 500     opens accounts 0 to 499
 *   npx tsx scripts/many.ts wishes 0 500   saves their goals again, if people.ts has new ones
 *   npx tsx scripts/many.ts fund 0 500     sends them test dollars
 *   npx tsx scripts/many.ts day 0 500      ends the day for their groups
 *
 * Accounts 600 to 607 come over LayerZero, and 700 to 707 over Axelar.
 * The others from 500 on are for trying it out with a few people first.
 *
 * Each step looks at what is done already, so it can be stopped and started
 * again without paying anyone twice.
 */
import type { Keypair } from "@stellar/stellar-sdk";
import { erc20Abi } from "viem";
import { approve } from "../src/lib/approve";
import { type ChainId, CHAINS, isLane, USUAL } from "../src/lib/chains";
import { feesOn, known, reader, relayer, sender } from "../src/lib/evm";
import { limitsOf } from "../src/lib/rules";
import { readSteps } from "../src/lib/steps";
import { ethereumKey, fromUnits, signAbroad, type Terms, toUnits } from "../src/lib/terms";
import type { Action, Rules, ToSign } from "../src/lib/types";
import { keyOf, LIMITED, LIMITED_GROUP, personAt } from "./people";

process.loadEnvFile(".env.local");

const { readWorkers } = await import("../src/lib/workers");
const { open } = await import("../src/lib/route");
const site = process.env.SEABE_URL ?? "http://localhost:3000";
const [step, first = "0", last = "500"] = process.argv.slice(2);
const numbers = Array.from({ length: Number(last) - Number(first) }, (_, i) => Number(first) + i);

const headers = { "content-type": "application/json", authorization: `Bearer ${process.env.CRON_SECRET}` };

function proof(key: Keypair) {
  const time = Math.floor(Date.now() / 1000);
  const signature = Buffer.from(key.sign(Buffer.from(`seabe:${key.publicKey()}:${time}`))).toString("hex");
  return { "x-seabe-signature": `${time}.${signature}` };
}

async function call<T>(path: string, method: string, body?: unknown, key?: Keypair): Promise<T> {
  const reply = await fetch(`${site}/api/${path}`, {
    method,
    headers: { ...headers, ...(key && proof(key)) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const answer = await reply.json();
  if (!reply.ok) throw new Error(`${path}: ${answer.error}`);
  return answer as T;
}

/** Asks what to sign, checks it, and signs it, as the page does on someone's phone. */
async function act(action: Action, keys: Keypair[]) {
  const { draft, entries, until } = await call<ToSign>("sign", "POST", action);
  await call("sign", "PUT", { draft, entries: await approve(action, entries, until, keys) });
}

/** Runs a few at a time, and goes on when one of them fails. */
async function each<T>(items: T[], atOnce: number, run: (item: T) => Promise<unknown>) {
  const waiting = [...items];
  let failed = 0;
  const worker = async () => {
    for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) {
      await run(item).catch((error) => {
        failed++;
        console.error(String(error.message ?? error).slice(0, 200));
      });
    }
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  console.log(`${items.length - failed} of ${items.length} done`);
}

/** What it costs on Arc to set down one person's rules and move their dollars. */
const ARC_FEES = 0.03;

/** The rules they sign: for Circle's way on every chain, or for LayerZero or Axelar alone. */
const waysOf = ({ from }: { from: ChainId }) => (isLane(from) ? [from] : USUAL.filter((id) => open.includes(id)));

const accounts = numbers.map((n) => ({ n, key: keyOf(n), person: personAt(n) }));
const saved = async () => {
  const found = new Map<string, Awaited<ReturnType<typeof readWorkers>>[number]>();
  for (let i = 0; i < accounts.length; i += 20) {
    const some = await readWorkers(accounts.slice(i, i + 20).map(({ key }) => key.publicKey()));
    for (const worker of some) found.set(worker.address, worker);
  }
  return found;
};

if (step === "join") {
  const there = await saved();
  const missing = accounts.filter(({ key }) => !there.has(key.publicKey()));
  // Four in one go, and a few goes at the same time.
  const batches = Array.from({ length: Math.ceil(missing.length / 4) }, (_, i) => missing.slice(i * 4, i * 4 + 4));
  await each(batches, 5, (batch) =>
    act(
      {
        kind: "join",
        people: batch.map(({ key, person }) => ({ ...person, ...limitsOf(person.rules), address: key.publicKey() })),
      },
      batch.map(({ key }) => key),
    ),
  );
  const joined = await saved();
  const without = accounts.filter(({ key, person }) => {
    const worker = joined.get(key.publicKey());
    return worker && waysOf(person).some((id) => !worker.abroad?.signed[id]);
  });
  await each(without, 8, async ({ key, person }) => {
    const address = key.publicKey();
    const at = ethereumKey(key).address;
    const terms = await call<Terms>(`accounts/${address}/abroad?at=${at}${isLane(person.from) ? `&way=${person.from}` : ""}`, "GET", undefined, key);
    const limits = limitsOf(person.rules as Rules);
    await act({ kind: "abroad", address, ...limits, abroad: await signAbroad(key, limits.dailyMax, terms) }, [key]);
  });
}

if (step === "wishes") {
  const there = await saved();
  const changed = accounts.filter(({ key, person }) => {
    const worker = there.get(key.publicKey());
    return worker && worker.goals !== person.goals;
  });
  await each(changed, 8, ({ key, person }) => call(`workers/${key.publicKey()}`, "PATCH", { goals: person.goals }, key));
}

if (step === "fund") {
  const from = relayer();
  for (const id of open) {
    const chain = reader(id);
    const token = { address: CHAINS[id].usdc, abi: erc20Abi } as const;
    const mine = accounts.filter(({ person }) => person.from === id);
    const balances = await Promise.all(
      mine.map(({ key }) =>
        chain.readContract({ ...token, functionName: "balanceOf", args: [ethereumKey(key).address] }),
      ),
    );
    // Someone who has money on record in Seabe was funded and has spent it.
    const there = await saved();
    const { recallList } = await import("../src/lib/locker");
    const without = mine.filter(({ key }, i) => balances[i] === 0n && there.has(key.publicKey()));
    const waiting: typeof mine = [];
    await each(without, 8, async (one) => {
      if ((await recallList("trips", one.key.publicKey())).length === 0) waiting.push(one);
    });
    // On Arc the network fees are paid in the same dollars, so some of them stay behind.
    const fees = id === "arc" ? ARC_FEES : 0;
    const funded = balances.filter((units) => units > 0n).length;
    let money = fromUnits(await chain.readContract({ ...token, functionName: "balanceOf", args: [from.address] })) - funded * fees;
    const poor = waiting.filter(({ person }) => (money -= person.dollars + fees) >= 0);
    console.log(id, waiting.length - poor.length, "have to wait for more test dollars");
    let nonce = await chain.getTransactionCount({ address: from.address, blockTag: "pending" });
    const sent: `0x${string}`[] = [];
    for (const { key, person } of poor) {
      const args = [ethereumKey(key).address, toUnits(person.dollars)] as const;
      sent.push(
        await sender(id, from).writeContract({ ...token, ...feesOn(id), functionName: "transfer", args, nonce: nonce++, chain: known[id], account: from }),
      );
    }
    const receipts = await Promise.all(sent.map((hash) => chain.waitForTransactionReceipt({ hash, timeout: 180_000 })));
    console.log(id, receipts.filter(({ status }) => status === "success").length, "of", poor.length, "funded");
  }
}

if (step === "day") {
  const there = await saved();
  const streets = [...new Set([...there.values()].map(({ street }) => street))];
  const limited = there.get(keyOf(LIMITED).publicKey())?.street;
  await each(streets, 6, async (street) => {
    const least = street === limited ? `?least=${LIMITED_GROUP.least}` : "";
    const reply = await fetch(`${site}/api/streets/${street}/day${least}`, { method: "POST", headers });
    for await (const step of readSteps(reply)) {
      if (step.type === "moved") {
        const { name, from, dollars, refused, landed } = step.trip;
        console.log(name, from, dollars, refused ? `REFUSED ${refused.asked} over ${refused.left}` : landed ? "arrived" : "sent");
      } else if (step.type === "bought") {
        console.log("BOUGHT", step.bought.share.name, step.bought.total.toFixed(2), step.bought.url);
      } else if (step.type === "nothing" || step.type === "stopped") console.log(step.type, step.reason);
      else if (step.type === "absent") console.log("absent", step.people.length);
    }
  });
}
