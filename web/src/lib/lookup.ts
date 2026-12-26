import { unstable_cache } from "next/cache";
import { type Clues, investigate } from "./investigator";
import { appKey } from "./usage";

const DAY = 24 * 60 * 60;

/**
 * Who owns an app, looked up at most once a day. A hundred people with the same
 * app then cost one search, and a sale of the company still shows the next day.
 */
export function lookUp(clues: Clues) {
  const { app, storeId = "", models = [], hint = "" } = clues;
  const key = ["owner-1", storeId || appKey(app), [...models].sort().join(), hint];
  return unstable_cache(() => investigate(clues), key, { revalidate: DAY })();
}
