import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import type { Person } from "./people";
import { appKey, type Usage } from "./usage";

function secret(): string {
  const key = process.env.RECEIPT_KEY;
  if (!key) throw new Error("RECEIPT_KEY is not set");
  return key;
}

/**
 * What goes on Stellar instead of the app's name: one person, one app, one day,
 * counted by one device.
 * It is keyed, because a plain hash of an app's name could be guessed.
 */
export const dayFingerprint = (member: string, { app, kind, date, source = "", company }: Usage): Buffer =>
  createHmac("sha256", secret())
    .update([member, kind, date, company ?? appKey(app), source].join("\n"))
    .digest();

/** What a family's choice for an app is stored under. */
export const choiceFingerprint = (salt: string, key: string): Buffer =>
  createHmac("sha256", secret()).update(`choice:${salt}:${key}`).digest();

/** The name the contract gives an order, worked out the same way as there. */
export function receiptFor(day: Buffer, units: number): Buffer {
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(units));
  return createHash("sha256").update(day).update(count).digest();
}

export const evidenceFingerprint = (evidence: unknown): Buffer =>
  createHash("sha256").update(JSON.stringify(evidence)).digest();

/** Text the browser holds for us and can't alter. */
export function seal(value: unknown): string {
  const body = Buffer.from(JSON.stringify(value)).toString("base64url");
  const mac = createHmac("sha256", secret()).update(`seal:${body}`).digest("base64url");
  return `${body}.${mac}`;
}

export function unseal<T>(sealed: string | undefined): T | null {
  const [body, mac] = (sealed ?? "").split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", secret()).update(`seal:${body}`).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return JSON.parse(Buffer.from(body, "base64url").toString()) as T;
}

/**
 * A family member's key in this demo, worked out from a secret so it needn't be
 * stored. In a real app it would stay on their phone.
 */
export const memberKey = (salt: string, person: Person): Keypair =>
  Keypair.fromRawEd25519Seed(
    createHmac("sha256", secret()).update(`member:${salt}:${person}`).digest(),
  );
