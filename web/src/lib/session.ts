import { cookies, headers } from "next/headers";
import { seal, unseal } from "./fingerprint";
import { isOn, type Key, openKey } from "./keys";
import type { Person } from "./people";

/**
 * One visitor's demo family. Sealed, so it can't be read or pointed at another
 * plan. `salt` finds the family members' test keys again; see `memberKey`.
 */
export type Session = {
  planId: number;
  salt: string;
  /** Whose device this is, if it belongs to one person. */
  person?: Person;
  /** Tells apart two devices of one person, so that what they count adds up. */
  device?: string;
};

const NAME = "seabe-family";

/** The family of this browser, if it is signed in. A key is not a sign-in. */
export async function getSession(): Promise<Session | null> {
  const session = unseal<Session>((await cookies()).get(NAME)?.value);
  const { salt, person, device } = session ?? {};
  if (salt && person && device && !(await isOn({ salt, person, device }))) return null;
  return session;
}

/** The browser that set up the pot. Only it can change or empty the pot. */
export async function getOwner(): Promise<Session | null> {
  const session = await getSession();
  return session?.person ? null : session;
}

/** The computer or source whose key came with the request. */
export async function getKey(): Promise<Key | null> {
  const header = (await headers()).get("authorization");
  const key = header ? await openKey(header.replace(/^Bearer /, "")) : null;
  // A family member's link signs in a browser. It isn't a key to report with.
  return key?.kind === "member" ? null : key;
}

export async function setSession(session: Session) {
  (await cookies()).set(NAME, seal(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 24 * 60 * 60,
  });
}
