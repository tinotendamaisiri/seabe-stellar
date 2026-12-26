import { cookies, headers } from "next/headers";
import { seal, unseal } from "./fingerprint";
import type { Memory } from "./memory";
import type { Person } from "./people";

/**
 * One visitor's demo family. Sealed, so it can't be pointed at another plan.
 * `salt` finds the family members' test keys again; see `memberKey`.
 */
export type Session = {
  planId: number;
  salt: string;
  memory: Memory;
  /** Whose device this is, if it belongs to one person. */
  person?: Person;
  /** Tells apart two devices of one person, so that what they count adds up. */
  device?: string;
};

const NAME = "seabe-family";

/**
 * A pass for a device or an AI assistant to act for one family member. Whoever
 * holds it can report use for that person and see the pot, and nothing else.
 */
export type Pass = { pass: true; planId: number; salt: string; person: Person; device: string };

/** The family of this browser, or of the device whose pass came with the request. */
export async function getSession(): Promise<Session | null> {
  const header = (await headers()).get("authorization");
  if (header) return openPass(header.replace(/^Bearer /, ""));
  return unseal<Session>((await cookies()).get(NAME)?.value);
}

/** The browser that set up the pot. Only it can change or empty the pot. */
export async function getOwner(): Promise<Session | null> {
  const session = unseal<Session>((await cookies()).get(NAME)?.value);
  return session?.person ? null : session;
}

export const makePass = ({ planId, salt }: Session, person: Person, device: string) =>
  seal({ pass: true, planId, salt, person, device } satisfies Pass);

export function openPass(sealed: string): Session | null {
  const pass = unseal<Partial<Pass>>(sealed);
  if (!pass?.pass) return null;
  const { planId, salt, person, device } = pass as Pass;
  return { planId, salt, person, device, memory: {} };
}

export async function setSession(session: Session) {
  (await cookies()).set(NAME, seal(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 24 * 60 * 60,
  });
}
