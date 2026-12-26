import { randomBytes } from "node:crypto";
import { memberKey, seal, unseal } from "./fingerprint";
import { keepNote, readNote } from "./notes";
import type { Person } from "./people";

/**
 * What someone can connect:
 * - member: a family member's own phone or browser. It is signed in, sees the
 *   pot, and can change that member's limit.
 * - computer: reports use, and pays for tokens as they are used.
 * - source: reports use. This is the one for browsers, assistants and other
 *   sites.
 *
 * Computers and sources only ever get a receipt. They never see the pot, the
 * amounts, the shares or the family.
 */
export const KEY_KINDS = ["member", "computer", "source"] as const;
export type KeyKind = (typeof KEY_KINDS)[number];

export type Key = { kind: KeyKind; planId: number; salt: string; person: Person; device: string };

/** One line in a person's list of connected things. */
export type Connected = { device: string; kind: KeyKind; name: string; since: string; off?: true };

type Owner = { salt: string; person: Person };
const memberOf = ({ salt, person }: Owner) => memberKey(salt, person).publicKey();

export const connectedBy = async (owner: Owner): Promise<Connected[]> =>
  (await readNote<Connected[]>(memberOf(owner), "connected")) ?? [];

/** Makes a key and puts it on the person's list, where it can be switched off. */
export async function connect(
  { planId, salt, person }: Owner & { planId: number },
  kind: KeyKind,
  name: string,
): Promise<string> {
  const device = randomBytes(6).toString("hex");
  const since = new Date().toISOString();
  const owner = { salt, person };
  await keepNote(memberOf(owner), "connected", [
    ...(await connectedBy(owner)),
    { device, kind, name, since } satisfies Connected,
  ]);
  return seal({ kind, planId, salt, person, device } satisfies Key);
}

export async function switchOff(owner: Owner, device: string): Promise<Connected[]> {
  const list = (await connectedBy(owner)).map((c) =>
    c.device === device ? { ...c, off: true as const } : c,
  );
  await keepNote(memberOf(owner), "connected", list);
  return list;
}

/** The key, if it is real and still switched on. */
export async function openKey(sealed: string): Promise<Key | null> {
  const key = unseal<Partial<Key>>(sealed);
  if (!key?.kind || !key.device) return null;
  return (await isOn(key as Key)) ? (key as Key) : null;
}

export const isOn = async (owner: Owner & { device: string }) =>
  (await connectedBy(owner)).some((c) => c.device === owner.device && !c.off);
