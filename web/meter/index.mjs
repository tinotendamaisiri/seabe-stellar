#!/usr/bin/env node
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { addDays, countOf, dayOf } from "./day.mjs";
import { makeSeed, publicKeyOf, signFor } from "./pay.mjs";
import { canRead, nameOf, screenOn } from "./screen.mjs";
import { tokensOn } from "./tokens.mjs";

/**
 * Runs on a person's own computer. All day it counts the tokens of every AI
 * tool there and signs for each one, and reports the numbers now and then. The
 * next morning it closes the day. See docs/reporting.md.
 */

const LOOK_MS = 15_000;
const REPORT_MS = 10 * 60_000;
/** How far back a closed market can hold up a day: a long weekend. */
const CLOSE_DAYS = 4;
const MOST_APPS = 12;
/** Ask for more dollars when less than this is left to sign for: 10 cents. */
const LOW = 1_000_000n;

const HOME = process.env.SEABE_HOME ?? join(homedir(), ".seabe");
const FILE = join(HOME, "meter.json");

const args = process.argv.slice(2);
const once = args.includes("--once");
const [site, key] = args.filter((arg) => !arg.startsWith("--"));

const saved = await readFile(FILE, "utf8").then(JSON.parse, () => null);
if (!key && !saved) {
  console.error("Copy the whole command from Seabe: npx <address>/meter.tgz <address> <key>");
  process.exit(1);
}

/** What has to survive a restart: the payment key, and what was signed for. */
const state =
  saved && (!key || saved.key === key)
    ? saved
    : { site: new URL(site).origin, key, seed: makeSeed(), since: addDays(dayOf(Date.now()), -1), owed: {}, closed: {}, moving: [] };

async function save() {
  await mkdir(HOME, { recursive: true, mode: 0o700 });
  await writeFile(`${FILE}.new`, JSON.stringify(state), { mode: 0o600 });
  await rename(`${FILE}.new`, FILE);
}

async function ask(method, path, body) {
  const response = await fetch(state.site + path, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${state.key}` },
    body: JSON.stringify(body),
  });
  if (response.ok) return response;
  const { error } = await response.json().catch(() => ({}));
  throw Object.assign(new Error(error ?? `Seabe answered ${response.status}.`), { status: response.status });
}

/** Reads a receipt, and remembers dollars that are still on their way. */
async function receipt(response) {
  const lines = (await response.text()).split("\n").filter(Boolean).map((line) => JSON.parse(line));
  for (const line of lines) {
    if (line.type === "moving") state.moving.push(line.transfer);
    if (line.type === "stopped") throw new Error(line.reason);
  }
  await save();
  return lines;
}

// ---- Paying by the token ----

const publicKey = publicKeyOf(state.seed);
const total = () => Object.values(state.owed).reduce((sum, owed) => sum + BigInt(owed), 0n);
/** The channel, the price of a token and which tools to pay for. */
let meter = null;
let known = "";
let signed = 0n;

async function readMeter(tools) {
  const names = tools.map(({ app, models }) => ({ app, models }));
  meter = await (await ask("POST", "/api/meter", { key: publicKey, tools: names })).json();
  known = JSON.stringify(names);
  const collected = BigInt(meter.channel.collected);
  if (signed < collected) signed = collected;
}

/** Signs for every token of the day so far, and has the channel topped up. */
async function pay(date, tools) {
  if (tools.length === 0) return;
  if (!meter || known !== JSON.stringify(tools.map(({ app, models }) => ({ app, models })))) {
    await readMeter(tools);
  }
  if (!meter.rate) return;
  const { price, per, dailyMax } = meter.rate;
  let owed = 0n;
  for (const company of meter.pays) {
    const units = company.reduce((sum, i) => sum + tools[i].tokens, 0);
    owed += (BigInt(price) * BigInt(Math.min(units, dailyMax))) / BigInt(per);
  }
  if (owed > BigInt(state.owed[date] ?? 0)) state.owed[date] = String(owed);

  const { address, balance, collected } = meter.channel;
  const available = BigInt(balance) + BigInt(collected);
  const next = total() < available ? total() : available;
  if (next > signed) {
    await ask("PATCH", "/api/meter", voucher(address, next));
    signed = next;
    state.signed = voucher(address, next);
    await save();
  }
  const short = total() > available || available - next < LOW;
  if (meter.pays.length > 0 && short && BigInt(balance) < LOW && state.moving.length === 0) {
    await receipt(await ask("PUT", "/api/meter", { key: publicKey }));
  }
}

const voucher = (channel, amount) => ({
  key: publicKey,
  total: String(amount),
  signature: signFor(state.seed, channel, amount),
});

/** Checks on dollars between the two blockchains. */
async function follow() {
  for (const transfer of [...state.moving]) {
    const lines = await receipt(await ask("POST", "/api/arrive", { transfer }));
    if (lines.length === 0) continue; // still on its way
    state.moving = state.moving.filter((t) => t !== transfer);
    meter = null;
    await save();
  }
}

// ---- Reporting ----

async function report(date, close) {
  const [tools, screen] = await Promise.all([tokensOn(date), screenOn(date)]);
  const apps = await Promise.all(
    screen.apps.slice(0, MOST_APPS).map(async ({ storeId, minutes }) => ({
      app: (await nameOf(storeId)).slice(0, 80),
      storeId,
      minutes: minutes.toString("base64"),
    })),
  );
  if (tools.length + apps.length === 0) return false;
  const unpaid = close && state.signed && BigInt(state.signed.total) > BigInt(meter?.channel.collected ?? 0);
  await receipt(
    await ask("POST", "/api/report", {
      today: dayOf(Date.now()),
      date,
      source: "computer",
      apps: [...tools, ...apps],
      close,
      ...(unpaid && { paid: state.signed }),
    }),
  );
  if (unpaid) meter = null;
  return { tools, screen };
}

/** Closes finished days. One whose market was shut is sent again each morning. */
async function closeDays() {
  const today = dayOf(Date.now());
  for (let back = CLOSE_DAYS; back > 0; back--) {
    const date = addDays(today, -back);
    if (date < state.since || state.closed[date] === today) continue;
    await pay(date, await tokensOn(date));
    // Dollars for these tokens are on their way, so close once they can be paid.
    if (state.moving.length > 0) return;
    if (await report(date, true)) say(`Closed ${date}.`);
    state.closed[date] = today;
    await save();
  }
}

// ---- The day ----

const say = (text) => console.log(`${process.stdout.isTTY ? "\r\x1b[K" : ""}${text}`);
const show = (text) => (process.stdout.isTTY ? process.stdout.write(`\r\x1b[K${text}`) : once && console.log(text));
const dollars = (amount) => `$${(Number(amount) / 10_000_000).toFixed(4)}`;

say("Seabe reads how many tokens your AI tools used, from the logs they keep here.");
say("It sends names, numbers and minutes to Seabe. It never sends your chats, code or files.");
if (process.platform === "darwin") {
  say(
    (await canRead())
      ? "It also reads the time in each app on this Mac, and on iPhones that share Screen Time with it."
      : "To add your screen time, allow this terminal in System Settings > Privacy & Security >\n" +
          "Full Disk Access, then start Seabe again. Tokens are counted without it.",
  );
}
await save();

let reported = 0;
async function look() {
  const date = dayOf(Date.now());
  const tools = await tokensOn(date);
  await follow();
  await pay(date, tools);
  await closeDays();
  if (Date.now() - reported > REPORT_MS) {
    const sent = await report(date, false);
    reported = Date.now();
    if (sent) {
      const { apps, phones } = sent.screen;
      const minutes = apps.reduce((sum, app) => sum + countOf(app.minutes), 0);
      const where = phones > 0 ? `this Mac and ${phones} iPhone or iPad` : "this computer";
      if (minutes > 0) say(`Reported ${minutes} minutes in ${apps.length} apps on ${where}.`);
    }
  }
  const tokens = tools.reduce((sum, tool) => sum + tool.tokens, 0);
  show(`Today: ${tokens.toLocaleString("en-US")} tokens. Signed for so far: ${dollars(signed)}.`);
}

let stopping = false;
process.on("SIGINT", () => {
  if (stopping) process.exit(1);
  stopping = true;
  say("Sending the last numbers…");
});

let last = "";
while (!stopping) {
  try {
    await look();
    last = "";
  } catch (error) {
    if (error.status === 401) {
      say("This key was switched off in Seabe. Get a new command there to start again.");
      process.exit(1);
    }
    if (error.message !== last) say(`${error.message} Trying again.`);
    last = error.message;
    if (once) process.exitCode = 1;
  }
  if (once) break;
  for (let waited = 0; waited < LOOK_MS && !stopping; waited += 250) {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
if (stopping) await report(dayOf(Date.now()), false).catch((error) => say(error.message));
process.exit();
