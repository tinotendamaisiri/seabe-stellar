import { ensureAccount, read, write } from "./chain";
import { choiceFingerprint, memberKey } from "./fingerprint";
import type { Investigation } from "./investigator";
import type { Person } from "./people";
import { plain, type Share, shareById } from "./shelf";
import { appKey } from "./usage";

/** What a family answers when it wants no share for an app. */
export const SKIP = "SKIP";

type Family = { planId: number; salt: string };

/** One answer covers every app of the same owner, or one app if the owner is unknown. */
export const choiceKey = (app: string, { verdict, owner }: Investigation) =>
  verdict !== "unsure" && owner ? `owner:${plain(owner)}` : `app:${appKey(app)}`;

/** The share this family picked before, or null if it hasn't been asked yet. */
export async function familyChoice(
  { planId, salt }: Family,
  app: string,
  finding: Investigation,
): Promise<Share | typeof SKIP | null> {
  const key = choiceFingerprint(salt, choiceKey(app, finding));
  const id = await read<string | undefined>("get_choice", { id: planId, app: key });
  if (!id) return null;
  return id === SKIP ? SKIP : shareById(id);
}

/** Writes the answer into the contract, signed by the member who gave it. */
export async function remember(
  { planId, salt }: Family,
  person: Person,
  key: string,
  share: Share | null,
) {
  const member = memberKey(salt, person);
  await ensureAccount(member.publicKey());
  const app = choiceFingerprint(salt, key);
  const args = { id: planId, member: member.publicKey(), app, ticker: share?.id ?? SKIP };
  await write("sponsor", "choose", args, { cosigner: member });
}
