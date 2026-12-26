import { cookies } from "next/headers";
import { seal, unseal } from "./fingerprint";
import type { Memory } from "./memory";

/**
 * One visitor's demo family. Sealed, so it can't be pointed at another plan.
 * `salt` finds the family members' test keys again; see `memberKey`.
 */
export type Session = { planId: number; salt: string; memory: Memory };

const NAME = "seabe-family";

export async function getSession(): Promise<Session | null> {
  return unseal<Session>((await cookies()).get(NAME)?.value);
}

export async function setSession(session: Session) {
  (await cookies()).set(NAME, seal(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 24 * 60 * 60,
  });
}
