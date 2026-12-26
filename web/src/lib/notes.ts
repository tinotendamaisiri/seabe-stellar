import { read, write } from "./chain";
import { lock, noteFingerprint, unlock } from "./fingerprint";

/**
 * Seabe has no database. What it has to remember about a person is kept in the
 * contract, locked, under a name that means nothing to anyone else.
 */
export const makeNote = (member: string, about: string, value: unknown) => ({
  about: noteFingerprint(member, about),
  sealed: lock(value),
});

export async function readNote<T>(member: string, about: string): Promise<T | null> {
  const sealed = await read<Uint8Array | undefined>("get_note", {
    about: noteFingerprint(member, about),
  });
  return sealed ? unlock<T>(sealed) : null;
}

export const keepNote = (member: string, about: string, value: unknown) =>
  write("agent", "keep", { note: makeNote(member, about, value) });
