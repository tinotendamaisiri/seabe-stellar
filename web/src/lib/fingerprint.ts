import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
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

/** What a note for one person is kept under. */
export const noteFingerprint = (member: string, about: string): Buffer =>
  createHmac("sha256", secret()).update(`note:${member}:${about}`).digest();

/** Locked with AES, so whoever carries it can't read it or change it. */
export function lock(value: unknown): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealKey(), nonce);
  const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

export function unlock<T>(locked: Uint8Array): T | null {
  try {
    const cipher = createDecipheriv("aes-256-gcm", sealKey(), locked.subarray(0, 12), {
      authTagLength: 16,
    });
    cipher.setAuthTag(locked.subarray(12, 28));
    const body = Buffer.concat([cipher.update(locked.subarray(28)), cipher.final()]);
    return JSON.parse(body.toString()) as T;
  } catch {
    return null;
  }
}

const sealKey = () => createHmac("sha256", secret()).update("seal").digest();

/** The same, as text for a browser or a device to hold. */
export const seal = (value: unknown): string => lock(value).toString("base64url");
export const unseal = <T>(sealed = ""): T | null => unlock<T>(Buffer.from(sealed, "base64url"));

/**
 * A family member's key in this demo, worked out from a secret so it needn't be
 * stored. In a real app it would stay on their phone.
 */
export const memberKey = (salt: string, person: Person): Keypair =>
  Keypair.fromRawEd25519Seed(
    createHmac("sha256", secret()).update(`member:${salt}:${person}`).digest(),
  );
