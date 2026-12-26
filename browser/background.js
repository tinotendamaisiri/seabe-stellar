/**
 * Notes which website is in front, minute by minute, and reports the day to
 * Seabe. It keeps names of websites and numbers, never a page or what was on it.
 */

const TICK = "tick";
const REPORT_MS = 10 * 60_000;
/** Longer without news means that the computer slept. */
const GAP_MS = 75_000;
const CLOSE_DAYS = 4;
/** Sites under five minutes a day are noise, and nobody's business. */
const LEAST_MINUTES = 5;
const MOST_SITES = 12;
const MINUTES = 24 * 60;

const dayOf = (at) => new Date(at).toLocaleDateString("en-CA");
const addDays = (date, days) => {
  const at = new Date(`${date}T12:00:00`);
  at.setDate(at.getDate() + days);
  return dayOf(at);
};

/**
 * What is kept on this computer:
 * - link: where to report, and with which key
 * - now: the site in front, and since when
 * - days: { date: { sites: { host: { minute: seconds } }, screen: { host: tokens }, account: { app: tokens } } }
 * - skip: sites the person doesn't want to count
 * - assistants: { host: whether it is an AI chat }
 */
const EMPTY = { link: null, now: null, days: {}, skip: [], assistants: {}, closed: {}, reportedAt: 0, problem: "" };
const load = () => chrome.storage.local.get(EMPTY);

/** Changes one after another, because the browser tells us several things at once. */
let line = Promise.resolve();
function change(edit) {
  const next = line.then(async () => {
    const state = await load();
    const result = await edit(state);
    await chrome.storage.local.set(state);
    return result;
  });
  line = next.catch(() => {});
  return next;
}

const dayIn = (state, date) => (state.days[date] ??= { sites: {}, screen: {}, account: {} });

// ---- Time ----

/** A website's name, without the page. Nothing for a computer at home or at work. */
export function siteOf(url) {
  if (!/^https?:/.test(url ?? "")) return null;
  const host = new URL(url).hostname.replace(/^(www|m|mobile)\./, "");
  const isPublic = host.includes(".") && !/^[\d.]+$|:|\.(local|internal|lan|home|corp|test)$/.test(host);
  return isPublic ? host : null;
}

/** The site someone is looking at, or null if they are away or in another app. */
async function inFront() {
  const window = await chrome.windows.getLastFocused().catch(() => null);
  if (!window?.focused || window.incognito) return null;
  const [tab] = await chrome.tabs.query({ active: true, windowId: window.id });
  if (!tab) return null;
  // A video plays on without anyone touching the keyboard.
  const state = await chrome.idle.queryState(60);
  if (state === "locked" || (state === "idle" && !tab.audible)) return null;
  return siteOf(tab.url);
}

async function look() {
  const site = await inFront();
  await change((state) => {
    const at = Date.now();
    const { now } = state;
    if (now?.site && at - now.at <= GAP_MS && !state.skip.includes(now.site)) spend(state, now.site, now.at, at);
    state.now = { site, at };
  });
}

function spend(state, site, from, to) {
  for (let at = from; at < to; ) {
    const time = new Date(at);
    const minute = time.getHours() * 60 + time.getMinutes();
    const next = Math.min(to, at - (at % 60_000) + 60_000);
    const seconds = (dayIn(state, dayOf(at)).sites[site] ??= {});
    seconds[minute] = (seconds[minute] ?? 0) + (next - at) / 1000;
    at = next;
  }
}

/** The minutes that were spent there for at least half, as one bit each. */
function bitsOf(seconds) {
  const bits = new Uint8Array(MINUTES / 8);
  let count = 0;
  for (const [minute, spent] of Object.entries(seconds)) {
    if (spent < 30) continue;
    bits[minute >> 3] |= 1 << (minute & 7);
    count++;
  }
  return { count, text: btoa(String.fromCharCode(...bits)) };
}

const sitesOn = (day, skip) =>
  Object.entries(day?.sites ?? {})
    .filter(([site]) => !skip.includes(site))
    .map(([site, seconds]) => ({ site, ...bitsOf(seconds) }))
    .sort((a, b) => b.count - a.count);

// ---- Reporting ----

async function ask(link, path, body) {
  const response = await fetch(link.site + path, {
    method: "POST",
    credentials: "omit",
    headers: { "content-type": "application/json", authorization: `Bearer ${link.key}` },
    body: JSON.stringify(body),
  });
  if (response.status === 401) throw new Error("This browser was switched off in Seabe. Connect it there again.");
  if (!response.ok) throw new Error("Seabe didn’t take the report. It will be sent again.");
  return response;
}

async function send(link, today, date, source, apps, close) {
  const response = await ask(link, "/api/report", { today, date, source, apps, close });
  const lines = (await response.text()).split("\n").filter(Boolean).map((text) => JSON.parse(text));
  if (lines.some(({ type }) => type === "stopped")) throw new Error("Seabe couldn’t finish. It will be sent again.");
  return lines.flatMap(({ type, transfer }) => (type === "moving" ? transfer : []));
}

async function report() {
  const { link, days, skip, closed, assistants } = await load();
  if (!link) return;
  const today = dayOf(Date.now());
  const moving = [];
  for (let back = CLOSE_DAYS; back >= 0; back--) {
    const date = addDays(today, -back);
    const day = days[date];
    if (!day || (back > 0 && closed[date] === today)) continue;
    const chats = Object.entries(day.screen).map(([app, tokens]) => ({ app, tokens }));
    const sites = sitesOn(day, skip)
      .filter(({ site, count }) => count >= LEAST_MINUTES && !day.screen[site])
      .slice(0, MOST_SITES)
      .map(({ site, text }) => ({ app: site, minutes: text }));
    const accounts = Object.entries(day.account).flatMap(([app, tokens]) => (tokens > 0 ? { app, tokens } : []));
    if (accounts.length > 0) await send(link, today, date, "account", accounts, false);
    const seen = [...chats, ...sites];
    if (seen.length > 0) moving.push(...(await send(link, today, date, "browser", seen, back > 0)));
    else if (accounts.length > 0 && back > 0) moving.push(...(await send(link, today, date, "account", accounts, true)));
    if (back > 0) await change((state) => void (state.closed[date] = today));
  }
  await change((state) => {
    state.reportedAt = Date.now();
    state.moving = [...(state.moving ?? []), ...moving];
    for (const date of Object.keys(state.days)) if (date < addDays(today, -7)) delete state.days[date];
  });
  await findAssistants(link, days, assistants);
}

/** Checks on dollars that are on their way between two blockchains. */
async function follow() {
  const { link, moving = [] } = await chrome.storage.local.get(["link", "moving"]);
  if (!link) return;
  for (const transfer of moving) {
    const text = await (await ask(link, "/api/arrive", { transfer })).text();
    if (!text.trim()) continue; // still on its way
    const next = text.trim().split("\n").map((l) => JSON.parse(l)).flatMap((l) => (l.type === "moving" ? l.transfer : []));
    await change((state) => {
      state.moving = [...(state.moving ?? []).filter((t) => t !== transfer), ...next];
    });
  }
}

/** Asks Seabe which of the new sites are AI chats, so that it can offer to count there. */
async function findAssistants(link, days, known) {
  const sites = [...new Set(Object.values(days).flatMap((day) => sitesOn(day, []).filter((s) => s.count > 0).map((s) => s.site)))];
  const fresh = sites.filter((site) => !(site in known));
  if (fresh.length === 0) return;
  const { ids } = await (await ask(link, "/api/assistants", { apps: fresh.map((id) => ({ app: id, id })) })).json();
  await change((state) => {
    for (const site of fresh) state.assistants[site] = ids.includes(site);
  });
}

/** Puts the counter on every site the person allowed. */
async function countWhereAllowed() {
  const { origins = [] } = await chrome.permissions.getAll();
  const own = chrome.runtime.getManifest().host_permissions;
  const matches = origins.filter((origin) => !own.includes(origin));
  const [there] = await chrome.scripting.getRegisteredContentScripts({ ids: ["chat"] });
  if (there) await chrome.scripting.unregisterContentScripts({ ids: ["chat"] });
  if (matches.length === 0) return;
  await chrome.scripting.registerContentScripts([
    { id: "chat", matches, js: ["count.js", "accounts.js", "chat.js"], runAt: "document_idle" },
  ]);
}

// ---- What the browser tells us ----

async function tick() {
  await look();
  const { reportedAt } = await load();
  try {
    await follow();
    if (Date.now() - reportedAt > REPORT_MS) await report();
    await change((state) => void (state.problem = ""));
  } catch (error) {
    await change((state) => void (state.problem = error.message));
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.alarms.create(TICK, { periodInMinutes: 0.5 });
  void countWhereAllowed();
});
chrome.runtime.onStartup.addListener(() => {
  void chrome.alarms.create(TICK, { periodInMinutes: 0.5 });
});
chrome.alarms.onAlarm.addListener(({ name }) => name === TICK && void tick());
chrome.tabs.onActivated.addListener(() => void look());
chrome.tabs.onUpdated.addListener((_, what) => (what.url || "audible" in what) && void look());
chrome.windows.onFocusChanged.addListener(() => void look());
chrome.idle.onStateChanged.addListener(() => void look());
chrome.permissions.onAdded.addListener(() => void countWhereAllowed());
chrome.permissions.onRemoved.addListener(() => void countWhereAllowed());

const ANSWERS = {
  connect: ({ site, key }) =>
    change((state) => {
      Object.assign(state, { link: { site, key }, closed: {}, reportedAt: 0, problem: "", moving: [] });
    }).then(tick),
  screen: ({ date, site, tokens }) =>
    change((state) => {
      const { screen } = dayIn(state, date);
      const name = siteOf(`https://${site}`);
      screen[name] = (screen[name] ?? 0) + tokens;
    }),
  account: ({ app, tokens }) =>
    change((state) => {
      for (const [date, count] of Object.entries(tokens)) {
        const { account } = dayIn(state, date);
        account[app] = Math.max(account[app] ?? 0, count);
      }
    }),
  skip: ({ site, on }) =>
    change((state) => {
      state.skip = on ? [...new Set([...state.skip, site])] : state.skip.filter((s) => s !== site);
      if (on) for (const day of Object.values(state.days)) delete day.sites[site];
    }),
  report: () => change((state) => void (state.reportedAt = 0)).then(tick),
  overview: async () => {
    await look();
    const state = await load();
    const day = state.days[dayOf(Date.now())] ?? { sites: {}, screen: {}, account: {} };
    const { origins = [] } = await chrome.permissions.getAll();
    return {
      connected: Boolean(state.link),
      problem: state.problem,
      sites: sitesOn(day, state.skip).filter(({ count }) => count > 0).map(({ site, count }) => ({ site, count })),
      skip: state.skip,
      tokens: { ...day.screen, ...day.account },
      offers: Object.keys(state.assistants).filter(
        (site) => state.assistants[site] && !origins.includes(`https://${site}/*`),
      ),
    };
  },
};
chrome.runtime.onMessage.addListener((message, sender, answer) => {
  const handle = ANSWERS[message?.type];
  if (!handle || sender.id !== chrome.runtime.id) return false;
  handle(message).then(answer, (error) => answer({ problem: error.message }));
  return true;
});
