/**
 * One person's day seen by six devices at once, reported to a running app. It
 * shows that every minute and token counts once: `npm run report [address]`
 */
export {};

const site = process.argv[2] ?? "http://localhost:3100";
const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const yesterday = new Date(Date.now() - DAY).toISOString().slice(0, 10);

type Step = { type: string; [key: string]: unknown };

const post = (path: string, body: unknown, headers: Record<string, string>) =>
  fetch(site + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

const made = await post(
  "/api/plan",
  { centsPerHour: 30, hoursPerDay: 2, centsPerThousand: 0.5, tokensPerDay: 100_000, monthlyCap: 5 },
  {},
);
if (!made.ok) throw new Error(await made.text());
const cookie = made.headers.getSetCookie()[0].split(";")[0];
console.log("pot", (await made.json()).url);

const asFamily = { cookie };

/** Each device gets a key of its own, for the same person. */
async function device(name: string) {
  const answer = await post("/api/keys", { person: "you", kind: "source", name }, asFamily);
  return { authorization: `Bearer ${(await answer.json()).key}` };
}

/** Minutes of the day, from the first up to but not including the last. */
function between(from: string, to: string) {
  const at = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const bits = Buffer.alloc(180);
  for (let m = at(from); m < at(to); m++) bits[m >> 3] |= 1 << (m & 7);
  return bits.toString("base64");
}

const lines = async (answer: Response) =>
  (await answer.text()).trim().split("\n").map((line) => JSON.parse(line) as Step);

function check(what: string, got: unknown, wanted: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(wanted);
  console.log(ok ? "ok  " : "FAIL", what, JSON.stringify(got), ok ? "" : `instead of ${JSON.stringify(wanted)}`);
  if (!ok) process.exitCode = 1;
}

type Total = { name: string; kind: string; units: number };

/** What the family sees, all devices together. */
async function total(kind: string) {
  const answer = await fetch(`${site}/api/day?person=you&date=${yesterday}`, { headers: asFamily });
  const { totals } = (await answer.json()) as { totals: Total[] };
  return totals.filter((t) => t.kind === kind).map((t) => t.units);
}

/** Every device only ever learns that its report arrived. */
async function report(as: Record<string, string>, source: string, apps: object[], close = false) {
  const answer = await post("/api/report", { today, date: yesterday, source, apps, close }, as);
  if (!answer.ok) throw new Error(`${answer.status} ${await answer.text()}`);
  return lines(answer);
}
const RECEIPT = [{ type: "received" }];

const [android, mac, chrome, laptop, signedIn, connector] = [
  await device("Android phone"),
  await device("Mac"),
  await device("Chrome"),
  await device("Laptop"),
  await device("AI account"),
  await device("Claude"),
];

console.log("\nTime");
const app = { app: "Instagram", storeId: "com.instagram.android" };
const morning = [{ ...app, minutes: between("08:00", "08:30") }];
check("a phone gets a receipt", await report(android, "phone", morning), RECEIPT);
check("the app on a phone", await total("SCREEN"), [30]);
await report(chrome, "browser", [{ app: "instagram.com", minutes: between("08:20", "08:50") }]);
check("the site, partly at the same time", await total("SCREEN"), [50]);
await report(mac, "computer", [
  { app: "Instagram", storeId: "com.burbn.instagram", minutes: between("21:00", "21:10") },
]);
check("an iPhone, read by a Mac", await total("SCREEN"), [60]);
await report(android, "phone", morning);
check("the phone again", await total("SCREEN"), [60]);

console.log("\nTokens");
const claude = (tokens: number) => [{ app: "Claude", tokens }];
await report(laptop, "computer", [{ app: "Claude Code", models: ["claude-opus-5-6"], tokens: 40_000 }]);
check("Claude Code on a laptop", await total("TOKENS"), [40_000]);
await report(chrome, "browser", [{ app: "claude.ai", tokens: 3_000 }]);
check("claude.ai in a browser", await total("TOKENS"), [43_000]);
await report(android, "phone", claude(2_000));
check("the app on a phone", await total("TOKENS"), [45_000]);
await report(signedIn, "account", claude(6_000));
check("the account that holds both chats", await total("TOKENS"), [46_000]);
await report(connector, "assistant", claude(1_000));
check("a chat that counts itself", await total("TOKENS"), [46_000]);

console.log("\nPrivacy");
const refused = async (path: string, init: RequestInit = {}) =>
  (await fetch(site + path, { ...init, headers: { "content-type": "application/json", ...chrome } })).status;
check("a key sees no pot", await (await fetch(`${site}/api/plan`, { headers: chrome })).json(), { family: null });
check("no day", await refused(`/api/day?person=you&date=${yesterday}`), 400);
check("no connected devices", await refused("/api/keys?person=you"), 400);
check("no limit to change", await refused("/api/limit", { method: "POST", body: '{"person":"you","dollars":1}' }), 400);
check("nothing to pay with", await refused("/api/meter", { method: "POST", body: "{}" }), 401);
check("no sign-in", await refused("/api/keys", { method: "PUT", body: JSON.stringify({ key: chrome.authorization.slice(7) }) }), 400);
const { connected } = await (await fetch(`${site}/api/keys?person=you`, { headers: asFamily })).json();
const { device: id } = connected.find((c: { name: string }) => c.name === "Chrome");
await fetch(`${site}/api/keys`, {
  method: "DELETE",
  headers: { "content-type": "application/json", ...asFamily },
  body: JSON.stringify({ person: "you", device: id }),
});
const off = await post("/api/report", { today, date: yesterday, source: "browser", apps: claude(1), close: false }, chrome);
check("switched off, it can’t report", off.status, 401);

console.log("\nThe next morning");
check("a device can close the day", await report(android, "phone", morning, true), RECEIPT);
for (const { type, ...rest } of await lines(await post("/api/day", { person: "you", date: yesterday, today }, asFamily))) {
  console.log("    ", type, JSON.stringify(rest).slice(0, 200));
}
