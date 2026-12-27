import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";

const keyed = (purpose: string, about: string): Buffer => {
  const secret = process.env.RECEIPT_KEY;
  if (!secret) throw new Error("RECEIPT_KEY is not set");
  return createHmac("sha256", secret).update(`${purpose}:${about}`).digest();
};

/** What a note is kept under. Outsiders can't tell what it is about. */
export const noteKey = (kind: string, about: string): Buffer => keyed(`note:${kind}`, about);

/** A Stellar key that only this server can work out, and always the same way. */
export const derived = (purpose: string, about: string): Keypair =>
  Keypair.fromRawEd25519Seed(keyed(purpose, about));

/**
 * The key a worker's agent signs with. Each worker has another one, and the
 * contract lets it do nothing but agree to a purchase within that worker's
 * limits. The worker's own key never leaves their device.
 */
export const agentKey = (worker: string): Keypair => derived("agent", worker);

/** Locks a value with AES, so whoever carries it can't read it or change it. */
export function lock(value: unknown): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyed("seal", ""), nonce);
  const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

export function unlock<T>(locked: Uint8Array): T | null {
  try {
    const nonce = locked.subarray(0, 12);
    const cipher = createDecipheriv("aes-256-gcm", keyed("seal", ""), nonce, { authTagLength: 16 });
    cipher.setAuthTag(locked.subarray(12, 28));
    const body = Buffer.concat([cipher.update(locked.subarray(28)), cipher.final()]);
    return JSON.parse(body.toString()) as T;
  } catch {
    return null;
  }
}

export const fingerprint = (text: string): Buffer => createHash("sha256").update(text).digest();
