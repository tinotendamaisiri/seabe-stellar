import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { countOf, minutesOf, startOf } from "./day.mjs";

/**
 * Time in apps on this Mac, and on an iPhone or iPad that shares its Screen Time
 * with this Mac (Settings > Screen Time > Share Across Devices). macOS keeps
 * both. Reading them takes Full Disk Access for the terminal. See NOTICE.
 */

const run = promisify(execFile);
const LIBRARY = process.env.SEABE_LIBRARY ?? join(homedir(), "Library");
const REMOTE = join(LIBRARY, "Biome/streams/restricted/App.InFocus/remote");
const KNOWLEDGE = join(LIBRARY, "Application Support/Knowledge/knowledgeC.db");

/** Apple counts seconds from 2001. */
const fromApple = (seconds) => Date.UTC(2001, 0, 1) + seconds * 1000;
const toApple = (at) => (at - Date.UTC(2001, 0, 1)) / 1000;

const sql = async (db, query) =>
  JSON.parse((await run("sqlite3", ["-readonly", "-json", db, query])).stdout || "[]");

/** The time in every app on one day: [{ app, storeId, minutes, where }]. */
export async function screenOn(date) {
  if (process.platform !== "darwin" && !process.env.SEABE_LIBRARY) return { apps: [], phones: 0 };
  const [mac, phones] = await Promise.all([onThisMac(date), onPhones(date)]);
  const times = new Map();
  for (const { id, from, to } of [...mac, ...phones.times]) {
    times.set(id, [...(times.get(id) ?? []), { from, to }]);
  }
  const apps = [];
  for (const [storeId, spans] of times) {
    const minutes = minutesOf(spans, date);
    if (countOf(minutes) > 0) apps.push({ storeId, minutes });
  }
  apps.sort((a, b) => countOf(b.minutes) - countOf(a.minutes));
  return { apps, phones: phones.devices };
}

/** Whether macOS lets us read these records at all. */
export const canRead = () =>
  readdir(REMOTE).then(
    () => true,
    (error) => error.code === "ENOENT",
  );

async function onThisMac(date) {
  // A copy, so that we never lock a database that macOS is using.
  const folder = await mkdtemp(join(tmpdir(), "seabe-"));
  const copy = join(folder, "knowledge.db");
  try {
    await copyFile(KNOWLEDGE, copy);
    await copyFile(`${KNOWLEDGE}-wal`, `${copy}-wal`).catch(() => {});
    const from = toApple(startOf(date));
    const rows = await sql(
      copy,
      `SELECT o.ZVALUESTRING AS id, o.ZSTARTDATE AS start, o.ZENDDATE AS end
       FROM ZOBJECT o LEFT JOIN ZSOURCE s ON s.Z_PK = o.ZSOURCE
       WHERE o.ZSTREAMNAME = '/app/usage' AND s.ZDEVICEID IS NULL
         AND o.ZVALUESTRING IS NOT NULL
         AND o.ZENDDATE > ${from} AND o.ZSTARTDATE < ${from + 90_000}`,
    );
    return rows.map(({ id, start, end }) => ({ id, from: fromApple(start), to: fromApple(end) }));
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EPERM") return [];
    throw error;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const IOS = 2;

async function onPhones(date) {
  const folders = await readdir(REMOTE).catch(() => []);
  if (folders.length === 0) return { devices: 0, times: [] };
  const peers = await sql(
    join(LIBRARY, "Biome/sync/sync.db"),
    `SELECT device_identifier AS id FROM DevicePeer WHERE platform = ${IOS}`,
  );
  const phones = folders.filter((folder) => peers.some(({ id }) => id === folder));
  const times = await Promise.all(phones.map((phone) => focusOn(join(REMOTE, phone), date)));
  return { devices: phones.length, times: times.flat() };
}

/** Turns "this app came to the front" and "it left" into times. */
async function focusOn(folder, date) {
  const names = (await readdir(folder)).filter((name) => /^\d+$/.test(name));
  names.sort((a, b) => Number(a) - Number(b));
  const events = [];
  for (const name of names) events.push(...readSegment(await readFile(join(folder, name))));
  events.sort((a, b) => a.at - b.at);

  const times = [];
  let open = null;
  for (const { id, at, front } of events) {
    if (open && front && open.id === id) continue;
    if (open && (front || open.id === id)) {
      times.push({ id: open.id, from: open.at, to: at });
      open = null;
    }
    if (front) open = { id, at };
  }
  const start = startOf(date);
  // Whatever is still in front counts once it has left.
  return times.filter(({ from, to }) => to > start && from < start + 90_000_000);
}

const WRITTEN = 1;

/** The records in one of Apple's SEGB files, of either version. */
export function readSegment(file) {
  const records = [];
  if (file.toString("latin1", 0, 4) === "SEGB") {
    // Version 2: records from byte 32, with a list of where they end at the back.
    const count = file.readInt32LE(4);
    const ends = [];
    for (let i = 0; i < count; i++) {
      const at = file.length - 16 * (count - i);
      ends.push({ end: file.readInt32LE(at), state: file.readInt32LE(at + 4) });
    }
    ends.sort((a, b) => a.end - b.end);
    let at = 32;
    for (const { end, state } of ends) {
      const stop = end + 32;
      if (state !== WRITTEN && state !== 3) continue;
      if (stop - at < 8) continue;
      if (state === WRITTEN) records.push(file.subarray(at + 8, stop));
      at = stop + ((4 - (end % 4)) % 4);
    }
  } else if (file.length > 56 && file.toString("latin1", 52, 56) === "SEGB") {
    // Version 1: every record says how long it is.
    const end = file.readUInt32LE(0);
    for (let at = 56; at + 32 <= end; ) {
      const length = file.readInt32LE(at);
      if (length < 0) break;
      if (file.readInt32LE(at + 4) === WRITTEN) records.push(file.subarray(at + 32, at + 32 + length));
      at += 32 + length;
      at += (8 - (at % 8)) % 8;
    }
  }
  return records.flatMap((record) => readFocus(record) ?? []);
}

/** One event: field 3 says whether the app came to the front, 4 when, 6 which app. */
function readFocus(record) {
  const fields = {};
  let at = 0;
  const varint = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      if (at >= record.length) throw new RangeError("cut off");
      const byte = record[at++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
  };
  try {
    while (at < record.length) {
      const tag = varint();
      const [field, kind] = [Math.floor(tag / 8), tag & 7];
      if (kind === 0) fields[field] = varint();
      else if (kind === 1) {
        fields[field] = record.readDoubleLE(at);
        at += 8;
      } else if (kind === 2) {
        const length = varint();
        fields[field] = record.toString("utf8", at, at + length);
        at += length;
      } else if (kind === 5) at += 4;
      else return null;
    }
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  if (at !== record.length || typeof fields[6] !== "string" || typeof fields[4] !== "number") return null;
  return { id: fields[6], at: fromApple(fields[4]), front: fields[3] === 1 };
}

const names = new Map();

/** What people call an app, from this Mac or from Apple's App Store. */
export async function nameOf(id) {
  if (!names.has(id)) names.set(id, (await nameHere(id)) ?? (await nameInStore(id)) ?? id);
  return names.get(id);
}

async function nameHere(id) {
  if (!/^[\w.-]+$/.test(id)) return null;
  const found = await run("mdfind", [`kMDItemCFBundleIdentifier == "${id}"`]).catch(() => null);
  const path = found?.stdout.split("\n")[0];
  return path ? path.split("/").at(-1).replace(/\.app$/, "") : null;
}

async function nameInStore(id) {
  const url = `https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(id)}`;
  const found = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    .then((response) => response.json())
    .catch(() => null);
  return found?.results?.[0]?.trackName ?? null;
}
