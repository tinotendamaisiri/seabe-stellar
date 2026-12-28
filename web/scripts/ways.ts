/**
 * Sends ten cents over every way from Ethereum and writes down how long each
 * takes, so that the agents have something to go by from the first evening on.
 *
 *   npx tsx scripts/ways.ts 500    with a test account of scripts/many.ts that has 30 cents there
 */
import { toHex } from "viem";
import { CHAINS, WAYS_FROM } from "../src/lib/chains";
import { keyOf } from "./people";

process.loadEnvFile(".env.local");

const { settleIn } = await import("../src/lib/journey");
const { save } = await import("../src/lib/locker");
const { docked, land, ledgerNow, moveFor, vouched } = await import("../src/lib/route");
const { readWorkers } = await import("../src/lib/workers");
const { waysNow } = await import("../src/lib/ways");

const DOLLARS = 0.1;
/** Axelar waits until Ethereum can no longer take the transaction back. */
const PATIENCE = 40 * 60;

const [worker] = await readWorkers([keyOf(Number(process.argv[2])).publicKey()]);
await settleIn(worker, ["sepolia"]);
for (const way of WAYS_FROM.sepolia) {
  const decision = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const since = await ledgerNow();
  const { hash } = await moveFor({ id: "sepolia", way }, worker.abroad!.address, worker.address, DOLLARS, decision);
  const left = Date.now();
  if (way === "cctp") await land(await vouched(CHAINS.sepolia.domain, hash, PATIENCE));
  else await docked(worker.address, since, PATIENCE);
  const seconds = Math.round((Date.now() - left) / 1000);
  await save([], [{ kind: "paces", about: way, value: seconds }]);
  console.log(way, hash, `${seconds} seconds`);
}
console.log(await waysNow("sepolia", DOLLARS, worker.address));
