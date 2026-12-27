/**
 * Lives through a whole day against a running Seabe, the way people's phones
 * do: workers join, clients tip them, their agents meet, and someone sells.
 * It checks every amount on Stellar itself.
 *
 *   npm run evening                                  a petrol station and a café
 *   npm run evening -- "a night market in Penang"    any place you like
 *   SEABE_URL=https://… npm run evening              against another address
 */
import { createHash } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import deployment from "../src/deployment.json";
import { read } from "../src/lib/chain";
import { fromShares, fromUsd, showUsd } from "../src/lib/money";
import { approve } from "../src/lib/approve";
import { readSteps } from "../src/lib/steps";
import type { Action, Bought, Person, StreetView, ToSign } from "../src/lib/types";

const site = process.env.SEABE_URL ?? "http://localhost:3000";
const place = process.argv[2] ?? "a petrol station in Harare and a café in Lisbon";
const street = [...crypto.getRandomValues(new Uint8Array(16))]
  .map((byte) => byte.toString(16).padStart(2, "0"))
  .join("");

let failures = 0;
function check(what: string, isTrue: boolean) {
  console.log(isTrue ? "  ok  " : "  FAIL", what);
  if (!isTrue) failures++;
}

async function call<T>(path: string, method: string, body?: unknown): Promise<T> {
  const reply = await fetch(`${site}/api/${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const answer = await reply.json();
  if (!reply.ok) throw new Error(`${path}: ${answer.error}`);
  return answer as T;
}

async function act(action: Action, keys: Keypair[]) {
  const { draft, entries, until } = await call<ToSign>("sign", "POST", action);
  const signed = await approve(action, entries, until, keys);
  return call<{ hash: string }>("sign", "PUT", { draft, entries: signed });
}

const look = () => call<StreetView>(`streets/${street}`, "GET");
const balance = async (id: string) =>
  fromUsd(await read<bigint>(deployment.token, "balance", { id }));

console.log(`\nPlace: ${place}\nStreet: ${site}/s/${street}\n`);
const { people } = await call<{ people: Person[] }>("invent", "POST", { description: place });
const keys = people.map(() => Keypair.random());
const joining = people.map((person, i) => ({ ...person, address: keys[i].publicKey() }));
for (const { name, work, where, goals } of people) console.log(`${name}, ${work}, ${where}\n  ${goals}`);
await act({ kind: "join", street, people: joining }, keys);

console.log("\nTips");
const tips = new Map<string, number>();
await Promise.all(
  joining.map(async ({ address }) => {
    const dollars = Math.round(150 + Math.random() * 350) / 100;
    tips.set(address, dollars);
    await call("tips", "POST", { workers: [address], dollars });
  }),
);
for (const { name, address } of joining) {
  check(`${name} got ${showUsd(tips.get(address)!)}`, (await balance(address)) === tips.get(address));
}
const before = await look();
check(
  "the street sees the same tips",
  before.workers.every((w) => w.tips === tips.get(w.address)),
);

console.log("\nThe meeting");
const reply = await fetch(`${site}/api/streets/${street}/day`, { method: "POST" });
const bought: Bought[] = [];
const nameOf = (who: string) => joining.find((p) => p.address === who)?.name;
for await (const step of readSteps(reply)) {
  if (step.type === "said") {
    const { name, text, backs, upTo } = step.line;
    console.log(`\n${name}: ${text}\n   [${backs ? `${backs.name}, up to ${showUsd(upTo)}` : "-"}]`);
  } else if (step.type === "absent") {
    for (const { name, why } of step.people) console.log(`\n${name} isn't there (${why})`);
  } else if (step.type === "decided") {
    for (const { name, amounts, why } of step.decisions) console.log(`\n${name} ${JSON.stringify(amounts)} ${why}`);
  } else if (step.type === "bought") {
    bought.push(step.bought);
    console.log(`\nBOUGHT ${step.bought.share.name}, ${showUsd(step.bought.total)} ${step.bought.url}`);
  } else if (step.type === "nothing" || step.type === "stopped") {
    console.log(`\n${step.type.toUpperCase()} ${step.reason}`);
    if (step.type === "stopped") failures++;
  }
}

console.log("\nWhat Stellar says");
for (const { address, name } of joining) {
  const put = bought.flatMap((b) => b.parts).filter((p) => p.who === address);
  const spent = put.reduce((sum, p) => sum + p.amount, 0);
  const left = await balance(address);
  check(`${nameOf(address)} put in ${showUsd(spent)} and has ${showUsd(left)} left`,
    Math.abs(tips.get(address)! - spent - left) < 1e-6);
  const held = await read<[string, { shares: bigint }][]>(deployment.seabe, "get_holdings", { worker: address });
  const total = held.reduce((sum, [, h]) => sum + fromShares(h.shares), 0);
  check(`${name} owns ${total} shares`, Math.abs(total - put.reduce((s, p) => s + p.shares, 0)) < 1e-9);
}
const after = await look();
for (const { id, minutes, bought } of after.meetings) {
  if (!bought) continue;
  const onChain = await read<Uint8Array>(deployment.seabe, "get_minutes", { meeting: Buffer.from(id, "hex") });
  const ours = createHash("sha256").update(minutes).digest("hex");
  check("the minutes match their fingerprint on Stellar", Buffer.from(onChain).toString("hex") === ours);
}

const [deal] = bought;
if (deal) {
  const { who, name } = deal.parts[0];
  const key = keys.find((k) => k.publicKey() === who)!;
  const held = after.workers.find((w) => w.address === who)!.holdings[0];
  const had = await balance(who);
  await act({ kind: "sell", address: who, ticker: held.share.id, shares: held.shares }, [key]);
  const got = (await balance(who)) - had;
  check(`${name} sold it all for ${showUsd(got)}`, Math.abs(got - held.shares * deal.price) < deal.price * 0.02);
  check("money from a sale is not a tip", (await look()).workers.find((w) => w.address === who)!.tips === 0);
}
console.log(failures === 0 ? "\nEverything adds up." : `\n${failures} checks failed.`);
process.exitCode = failures === 0 ? 0 : 1;
