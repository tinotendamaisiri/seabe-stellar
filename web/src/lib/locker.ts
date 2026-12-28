import deployment from "../deployment.json";
import { read, write } from "./chain";
import { lock, noteKey, unlock } from "./secrets";

/**
 * What Seabe remembers, locked and kept by the locker contract. It needs no
 * database, so a clone of this repository works as it is.
 *
 * - worker: a worker's profile, by address.
 * - diary: what a worker's agent keeps to itself and has told its person.
 * - meeting: the minutes of a meeting and what it bought.
 * - handover: an account's key on its way to another device, locked there and not by us.
 * - login: an account's key as a second passkey locked it, by the passkey's address.
 * - street, meetings: lists of the workers and meetings of one street.
 * - streets: a list for each day of the streets that someone joined, and one of
 *   the groups that people with an account of their own are in.
 * - trips: a list for each worker of the dollars that left another chain for them, and one of
 *   the meetings that anything was moved for.
 * - tips: a list for each worker of the tips that were paid out on another chain.
 * - paces: how many seconds the journeys to Stellar took, a list for each way.
 * - returns: a list for each day of the dollars on their way back, for the next tips.
 * - outs: a list for each worker of what they sent to other wallets.
 * - landings: a list for each day of the dollars that people are sending out from other chains.
 * - uses: what costs AI time and was done today, for each account, visitor and the whole site.
 */
type NoteKind = "worker" | "diary" | "meeting" | "handover" | "login";
type ListKind = "streets" | "street" | "meetings" | "uses" | "trips" | "tips" | "paces" | "returns" | "outs" | "landings";
type Entry<K> = { kind: K; about: string; value: unknown };

const seal = <K extends string>(entries: Entry<K>[]) =>
  entries.map(({ kind, about, value }) => ({ key: noteKey(kind, about), sealed: lock(value) }));

/** Saves everything in one transaction, or nothing. */
export async function save(put: Entry<NoteKind>[], add: Entry<ListKind>[] = []): Promise<void> {
  await write("agent", deployment.locker, "save", { put: seal(put), add: seal(add) });
}

/** One value for each name, in the same order. Missing ones are null. */
export async function recall<T>(kind: NoteKind, about: string[]): Promise<(T | null)[]> {
  if (about.length === 0) return [];
  const keys = about.map((name) => noteKey(kind, name));
  const notes = await read<(Uint8Array | null | undefined)[]>(deployment.locker, "read", { keys });
  return notes.map((sealed) => (sealed ? unlock<T>(sealed) : null));
}

export async function recallList<T>(kind: ListKind, about: string): Promise<T[]> {
  const sealed = await read<Uint8Array[]>(deployment.locker, "list", { key: noteKey(kind, about) });
  return sealed.map((note) => unlock<T>(note)).filter((value) => value !== null);
}

/** A date as the name of a list: today, or so many days ago. */
export const dayName = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
