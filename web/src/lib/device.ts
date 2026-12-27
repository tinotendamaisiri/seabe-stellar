"use client";

import { Keypair } from "@stellar/stellar-sdk";
import { approve } from "./approve";
import { ACCOUNTS, MINE } from "./mine";
import type { Action, ToSign } from "./types";

/**
 * The workers' keys on this phone or computer. They are made here and stay
 * here: the server only ever sees what they signed.
 */
const STORE = "seabe-keys";
const STREETS = "seabe-streets";

function load<T>(name: string, empty: T): T {
  try {
    return JSON.parse(localStorage.getItem(name) ?? "") as T;
  } catch {
    return empty;
  }
}

const secrets = () => load<Record<string, string>>(STORE, {});

export const heldHere = (): string[] => Object.keys(secrets());

export function keep(keys: Keypair[]) {
  const added = Object.fromEntries(keys.map((key) => [key.publicKey(), key.secret()]));
  localStorage.setItem(STORE, JSON.stringify({ ...secrets(), ...added }));
}

export type KnownStreet = { id: string; label: string };
export const streetsHere = (): KnownStreet[] => load<KnownStreet[]>(STREETS, []);
export function rememberStreet(street: KnownStreet) {
  const others = streetsHere().filter(({ id }) => id !== street.id);
  localStorage.setItem(STREETS, JSON.stringify([street, ...others].slice(0, 5)));
}

/** The tipping accounts that were opened on this device for the person who holds it. */
export type OwnAccount = { address: string; name: string };
export const accountsHere = (): OwnAccount[] => load<OwnAccount[]>(ACCOUNTS, []);
export function rememberAccount(account: OwnAccount) {
  const others = accountsHere().filter((a) => a.address !== account.address);
  localStorage.setItem(ACCOUNTS, JSON.stringify([account, ...others]));
  setMine(account.address);
}

export const loggedIn = (): string => localStorage.getItem(MINE) ?? accountsHere()[0]?.address ?? "";
function setMine(address: string) {
  localStorage.setItem(MINE, address);
  dispatchEvent(new Event(MINE));
}
/** The key stays, because on some devices it is the only copy. */
export const logOut = () => setMine("");
/** Calls back when someone logs in or out, here or in another tab. */
export function onLogIn(changed: () => void) {
  addEventListener(MINE, changed);
  addEventListener("storage", changed);
  return () => {
    removeEventListener(MINE, changed);
    removeEventListener("storage", changed);
  };
}

function keyOf(address: string): Keypair {
  const secret = secrets()[address];
  if (!secret) throw new Error("This worker’s key is on another phone.");
  return Keypair.fromSecret(secret);
}

/** A link that makes another phone this worker's own. The key stays after the #. */
export const phoneLink = (page: string, address: string) =>
  `${location.origin}${page}#phone=${keyOf(address).secret()}`;

/** Takes in the key from such a link and wipes it from the address bar. */
export function acceptPhoneLink() {
  const secret = location.hash.match(/^#phone=(S[A-Z2-7]{55})$/)?.[1];
  if (!secret) return;
  history.replaceState(null, "", location.pathname);
  keep([Keypair.fromSecret(secret)]);
}

/** Shows the server that this device holds the worker's key, without sending it. */
export function proofFor(worker: string): Record<string, string> {
  const time = Math.floor(Date.now() / 1000);
  const signature = keyOf(worker).sign(new TextEncoder().encode(`seabe:${worker}:${time}`));
  const hex = [...signature].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { "x-seabe-signature": `${time}.${hex}` };
}

export async function call<T>(path: string, method = "GET", body?: unknown, worker?: string) {
  const headers = { "content-type": "application/json", ...(worker && proofFor(worker)) };
  const reply = await fetch(`/api/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const answer = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(answer.error ?? "Seabe didn’t answer. Please try again.");
  return answer as T;
}

/** Asks what to sign, signs it on this device, and sends it. */
export async function act(action: Action): Promise<void> {
  const workers = action.kind === "join" ? action.people.map((p) => p.address) : [action.address];
  const { draft, entries, until } = await call<ToSign>("sign", "POST", action);
  const signed = await approve(action, entries, until, workers.map(keyOf));
  await call("sign", "PUT", { draft, entries: signed });
}

export const newKeys = (count: number) => {
  const keys = Array.from({ length: count }, () => Keypair.random());
  keep(keys);
  return keys.map((key) => key.publicKey());
};
