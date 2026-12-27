"use client";

import { Keypair } from "@stellar/stellar-sdk";

/**
 * Logging in with a face, a finger or the screen lock. A passkey can turn a
 * fixed text into 32 bytes that only it can produce (WebAuthn's PRF extension),
 * and those are the seed of the worker's Stellar key. Phones sync passkeys, so
 * the same account opens on each of the worker's devices, and we store nothing.
 */
const FIXED = new TextEncoder().encode("seabe: the key of my tipping account");

const prf = { eval: { first: FIXED } };
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size));

function keyFrom(passkey: Credential | null): Keypair | null {
  const found = (passkey as PublicKeyCredential | null)?.getClientExtensionResults().prf?.results?.first;
  return found ? Keypair.fromRawEd25519Seed(Buffer.from(found as ArrayBuffer)) : null;
}

async function ask(only: PublicKeyCredentialDescriptor[] = []): Promise<Keypair | null> {
  return keyFrom(
    await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        userVerification: "required",
        allowCredentials: only,
        extensions: { prf },
      },
    }),
  );
}

/** A new account's key from a new passkey, or null where the device or the person won't make one. */
export async function makePasskey(name: string): Promise<Keypair | null> {
  if (!window.PublicKeyCredential) return null;
  try {
    const made = await navigator.credentials.create({
      publicKey: {
        rp: { name: "Seabe" },
        user: { id: random(16), name, displayName: name },
        challenge: random(32),
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        extensions: { prf },
      },
    });
    if (!made) return null;
    // Some devices give the bytes only when the passkey is used, not when it is made.
    return keyFrom(made) ?? (await ask([{ type: "public-key", id: (made as PublicKeyCredential).rawId }]));
  } catch {
    return null;
  }
}

/** The key of the account that the person picks on their device. */
export async function readPasskey(): Promise<Keypair> {
  const key = window.PublicKeyCredential ? await ask().catch(() => null) : null;
  if (!key) {
    throw new Error("That didn’t open an account. Try again, or use the phone you signed up on.");
  }
  return key;
}
