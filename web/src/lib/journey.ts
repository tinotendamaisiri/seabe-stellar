import type { Hex } from "viem";
import { type ChainId, isLane } from "./chains";
import { explorerAt, explorerTx } from "./explorer";
import { recallList, save } from "./locker";
import { type Abroad, legs } from "./purse";
import { docked, enforce, land, ledgerNow, moveFor, rulesOn, vouched } from "./route";
import type { Trip } from "./types";
import type { Worker } from "./workers";

/** Dollars that left another chain, written down before we wait for them, so that they can't get lost. */
type Sent = { from: ChainId; hash: Hex };

/** LayerZero and Axelar wait until Ethereum can no longer take the transaction back. */
const LANE_SECONDS = 30 * 60;

export type Traveller = { worker: Worker; purse: Abroad; dollars: number };

/** Puts the newest rules on the chain first, if someone changed them since. */
async function obey(id: ChainId, { abroad }: Worker) {
  const signed = abroad?.signed[id];
  if (!signed) throw new Error(`No rules signed for ${id}`);
  const { version } = await rulesOn(id, abroad.address);
  if (version < signed.rules.version) await enforce(id, abroad.address, signed);
}

/** The network can drop a transaction when it is busy. Circle takes each message once, so trying again is safe. */
async function landSurely(id: ChainId, hash: Hex): Promise<string> {
  const message = await vouched(id, hash, 120);
  return land(message).catch(() => land(message));
}

/** Has the agent ask for dollars on one chain. The contract there decides. */
async function depart(worker: Worker, from: ChainId, dollars: number, decision: Hex) {
  await obey(from, worker);
  const { hash, refused } = await moveFor(from, worker.abroad!.address, worker.address, dollars, decision);
  const trip: Trip = {
    ...{ who: worker.address, name: worker.name, from, dollars },
    sent: explorerAt(from, hash),
    ...(refused && { refused }),
  };
  return { trip, hash };
}

/**
 * Brings everyone's dollars to Stellar, all at the same time, once their agents
 * have decided. Each step is told as it happens. Someone whose dollars don't
 * make it in time is left out of the purchase, and the others go on.
 */
export async function* bringAll(travellers: Traveller[], decision: Hex): AsyncGenerator<Trip> {
  const news: Trip[] = [];
  let wake = () => {};
  const tell = (trip: Trip) => {
    news.push(trip);
    wake();
  };
  const travel = async ({ worker, purse, dollars }: Traveller) => {
    for (const leg of legs(dollars, purse)) {
      const since = await ledgerNow();
      const { trip, hash } = await depart(worker, leg.id, leg.dollars, decision);
      tell(trip);
      if (trip.refused) return;
      try {
        await save([], [{ kind: "trips", about: worker.address, value: { from: leg.id, hash } satisfies Sent }]);
        const landed = isLane(leg.id)
          ? await docked(worker.address, since, LANE_SECONDS)
          : await landSurely(leg.id, hash);
        tell({ ...trip, landed: explorerTx(landed) });
      } catch (error) {
        console.error(error);
        tell({ ...trip, isLate: true });
      }
    }
  };
  let isDone = false;
  const all = Promise.all(travellers.map((one) => travel(one).catch((error) => console.error(error)))).then(() => {
    isDone = true;
    wake();
  });
  for (;;) {
    const trip = news.shift();
    if (trip) yield trip;
    else if (isDone) break;
    else await new Promise<void>((done) => (wake = done));
  }
  await all;
}

/** The agent asks for more than its person allows, and the contract puts its no on the public record. */
export const askTooMuch = async (worker: Worker, from: ChainId, dollars: number, decision: Hex): Promise<Trip> =>
  (await depart(worker, from, dollars, decision)).trip;

/** Brings in what was still on its way when a meeting broke off. Circle lets it arrive only once. */
export async function finishTrips(worker: Worker): Promise<void> {
  if (!worker.abroad) return;
  const last = (await recallList<Sent>("trips", worker.address)).at(-1);
  // LayerZero and Axelar deliver by themselves.
  if (!last || isLane(last.from)) return;
  try {
    await land(await vouched(last.from, last.hash, 1));
  } catch {
    // It has arrived already, or Circle needs a little longer.
  }
}
