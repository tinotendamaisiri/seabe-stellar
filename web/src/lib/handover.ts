"use client";

import { Keypair } from "@stellar/stellar-sdk";
import { call, keep, keyOf, notePasskey } from "./device";
import { makePasskey, readPasskey } from "./passkey";
import type { AccountView } from "./types";

/**
 * Opening an account on a second device. Passkeys sync only within one maker's
 * devices, so an account made on a computer may not open on a phone by itself.
 *
 * - A code: the device that is logged in locks the account's key with a random
 *   one, which is only in the code it shows. Our server passes on the locked
 *   key once, and can't open it.
 * - A passkey of the second device: it locks the account's key in the same way,
 *   so that this device can log in again without a code.
 */
const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const fromHex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size));

/** An AES key from 32 secret bytes that may also be used for something else. */
async function lockFrom(secret: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new Uint8Array(secret), "HKDF", false, ["deriveKey"]);
  const info = new TextEncoder().encode("seabe: lock an account's key");
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function seal(account: Keypair, secret: Uint8Array): Promise<string> {
  const iv = random(12);
  const seed = new Uint8Array(account.rawSecretKey());
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await lockFrom(secret), seed);
  return hex(iv) + hex(new Uint8Array(body));
}

async function unseal(sealed: string, secret: Uint8Array): Promise<Keypair> {
  const bytes = fromHex(sealed);
  const [iv, body] = [bytes.slice(0, 12), bytes.slice(12)];
  const seed = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await lockFrom(secret), body);
  return Keypair.fromRawEd25519Seed(Buffer.from(seed));
}

/** Keeps the key here, once the server has shown that it opens an account. */
async function open(key: Keypair): Promise<string> {
  const address = key.publicKey();
  await call<AccountView>(`accounts/${address}`, "GET", undefined, key);
  keep([key]);
  return address;
}

/** A link that opens this account on one other device, once, within a few minutes. */
export async function makeCode(address: string): Promise<string> {
  const [id, secret] = [hex(random(16)), random(32)];
  const sealed = await seal(keyOf(address), secret);
  const { site } = await call<{ site: string | null }>(`accounts/${address}/handover`, "POST", { id, sealed }, address);
  return `${site ?? location.origin}/login#add=${id}.${hex(secret)}`;
}

export type Code = { id: string; secret: string };

/** Takes the code out of the address bar, if someone came here by scanning one. */
export function codeInLink(): Code | null {
  const [, id, secret] = location.hash.match(/^#add=([0-9a-f]{32})\.([0-9a-f]{64})$/) ?? [];
  if (!id) return null;
  history.replaceState(null, "", location.pathname);
  return { id, secret };
}

/** Opens the account behind a code on this device. */
export async function openWithCode({ id, secret }: Code): Promise<string> {
  const { sealed } = await call<{ sealed: string }>(`handover/${id}`, "POST");
  return open(await unseal(sealed, fromHex(secret)));
}

/** Lets this device log in to the account with its own passkey from now on. */
export async function addPasskey(address: string, name: string): Promise<void> {
  const passkey = await makePasskey(name);
  if (!passkey) throw new Error("Your phone didn’t save it. You can still use your account here.");
  const sealed = await seal(keyOf(address), passkey.rawSecretKey());
  await call(`logins/${passkey.publicKey()}`, "PUT", { sealed }, passkey);
  notePasskey(address);
}

/** Logs in with a passkey: the account's own, or one that was added on another device. */
export async function logIn(failure: string): Promise<string> {
  const passkey = await readPasskey();
  if (!passkey) throw new Error(failure);
  const { sealed } = await call<{ sealed: string | null }>(
    `logins/${passkey.publicKey()}`,
    "GET",
    undefined,
    passkey,
  );
  const address = await open(sealed ? await unseal(sealed, passkey.rawSecretKey()) : passkey);
  notePasskey(address);
  return address;
}
