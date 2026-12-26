import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import type { Person } from "./people";

function secret(): string {
  const key = process.env.RECEIPT_KEY;
  if (!key) throw new Error("RECEIPT_KEY is not set");
  return key;
}

/**
 * What goes on Stellar instead of the payment message. It is keyed, because a
 * plain hash of a short transaction code could be guessed, and built from the
 * code alone, so rewording a message doesn't make it a new payment.
 */
export const receiptFingerprint = (reference: string): Buffer =>
  createHmac("sha256", secret())
    .update(reference.toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .digest();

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
