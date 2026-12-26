import { hash } from "@stellar/stellar-sdk";
import { read, write } from "./chain";
import { type Clues, type Investigation, investigate } from "./investigator";
import { appKey } from "./usage";

const DAY = 24 * 60 * 60 * 1000;

/** Companies get sold, and an unclear answer may be clear tomorrow. */
const goodFor = ({ verdict }: Investigation) => (verdict === "unsure" ? 1 : 30) * DAY;
const isFresh = (found: Investigation) => Date.now() - Date.parse(found.checkedAt) < goodFor(found);

/** Goes up when an answer holds something new, so that old answers are looked up again. */
const VERSION = 2;

/** What this server has read from the table, to save asking for it again. */
const seen = new Map<string, Investigation>();

/**
 * Who owns an app. The first person to use it anywhere causes one search. The
 * answer goes into a table on Stellar that every family shares, with the pages
 * it came from and the date. The table starts empty and fills from real use.
 */
export async function lookUp(clues: Clues): Promise<Investigation> {
  const { app, storeId = "", models = [], hint } = clues;
  // What a family told us holds for that family alone.
  if (hint) return investigate(clues);

  // The name is part of it, so that a made-up name can't take a real app's place.
  const names = JSON.stringify([VERSION, storeId, appKey(app), [...models].sort()]);
  const key = Buffer.from(hash(Buffer.from(names)));
  const id = key.toString("hex");
  const known = seen.get(id) ?? (await recall(key));
  if (known && isFresh(known)) {
    seen.set(id, known);
    return known;
  }
  const found = await investigate(clues);
  seen.set(id, found);
  // Not worth stopping for: the next person would only search again.
  await write("agent", "learn", { app: key, found: Buffer.from(JSON.stringify(found)) }).catch(
    console.error,
  );
  return found;
}

async function recall(app: Buffer): Promise<Investigation | null> {
  const found = await read<Uint8Array | undefined>("get_known", { app });
  return found ? JSON.parse(Buffer.from(found).toString()) : null;
}
