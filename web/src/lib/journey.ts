import type { Hex } from "viem";
import { pickWay } from "./agent";
import { type ChainId, CHAINS, type WayId } from "./chains";
import { inDollars } from "./lumens";
import { explorerAt, explorerTx } from "./explorer";
import { recallList, save } from "./locker";
import { type Abroad, legs } from "./purse";
import { docked, enforce, keptBy, land, ledgerNow, moveFor, open, rulesOn, vouched } from "./route";
import { signedFor } from "./terms";
import type { Trip } from "./types";
import { waysNow } from "./ways";
import type { Worker } from "./workers";

/** Dollars that left another chain, written down before we wait for them, so that they can't get lost. */
type Sent = { from: ChainId; way: WayId; hash: Hex };

export type Traveller = { worker: Worker; ran: Set<string>; purse: Abroad; dollars: number };

/** Puts the newest rules on the chain, if they aren't there yet. */
async function obey(id: ChainId, { abroad }: Worker) {
  const signed = signedFor(id, abroad);
  if (!abroad || !signed) throw new Error(`No rules signed for ${id}`);
  const { version } = await rulesOn(id, abroad.address);
  if (version < signed.rules.version) await enforce(id, abroad.address, signed);
}

/** Puts someone's rules on every chain where they were just tipped, so that their agent needn't wait for it later. */
export const settleIn = async (worker: Worker, chains: ChainId[] = open): Promise<void> => {
  await Promise.all(chains.map((id) => obey(id, worker)));
};

/** The network can drop a transaction when it is busy. Circle takes each message once, so trying again is safe. */
export async function landSurely(id: ChainId, hash: Hex, seconds: number) {
  const message = await vouched(CHAINS[id].domain, hash, seconds);
  const landed = await land(message).catch(() => land(message));
  return { ...landed, taken: keptBy(message) };
}

type Leg = { id: ChainId; way: WayId; dollars: number; why?: string };

/** Has the agent ask for dollars on one chain. The contract there decides. */
async function depart(worker: Worker, { id, way, dollars, why }: Leg, decision: Hex) {
  await obey(id, worker);
  const { hash, refused, cost } = await moveFor({ id, way }, worker.abroad!.address, worker.address, dollars, decision);
  const trip: Trip = {
    ...{ who: worker.address, name: worker.name, from: id, way, dollars },
    ...(why && { why }),
    sent: explorerAt(id, hash),
    ...(refused && { refused }),
  };
  return { trip, hash, cost };
}

/**
 * Brings everyone's dollars to Stellar, all at the same time, once their agents
 * have decided. Each agent picks the way itself. Each step is told as it
 * happens. Someone whose dollars don't make it before `end` is left out of the
 * purchase, and the others go on.
 */
export async function* bringAll(travellers: Traveller[], decision: Hex, end: number): AsyncGenerator<Trip> {
  const news: Trip[] = [];
  let wake = () => {};
  const tell = (trip: Trip) => {
    news.push(trip);
    wake();
  };
  const secondsLeft = () => Math.max(1, Math.round((end - Date.now()) / 1000));
  const travel = async ({ worker, ran, purse, dollars }: Traveller) => {
    for (const { id, dollars: part } of legs(dollars, purse)) {
      const ways = await waysNow(id, part, worker.address);
      const choice = await pickWay({ worker, ran }, { dollars: part, ways, secondsLeft: secondsLeft() });
      const since = await ledgerNow();
      const { trip, hash, cost } = await depart(worker, { id, dollars: part, ...choice }, decision);
      const left = Date.now();
      tell(trip);
      if (trip.refused) return;
      const { way } = choice;
      try {
        await save([], [{ kind: "trips", about: worker.address, value: { from: id, way, hash } satisfies Sent }]);
        // LayerZero and Axelar are paid for the message, and deliver it themselves.
        const landed =
          way === "cctp"
            ? await landSurely(id, hash, secondsLeft())
            : { hash: await docked(worker.address, since, secondsLeft()), taken: 0, lumens: 0 };
        const [receiving, message] = [await inDollars(landed.lumens), ways.find((one) => one.way === way)?.message];
        const fees =
          cost !== undefined && receiving !== undefined && typeof message === "number"
            ? { taken: landed.taken, sending: cost, message, receiving }
            : undefined;
        tell({ ...trip, landed: explorerTx(landed.hash), ...(fees && { fees }) });
        // Later agents look at how long it took.
        await save([], [{ kind: "paces", about: way, value: Math.round((Date.now() - left) / 1000) }]).catch(console.error);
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
export const askTooMuch = async (worker: Worker, id: ChainId, dollars: number, decision: Hex): Promise<Trip> =>
  (await depart(worker, { id, way: "cctp", dollars }, decision)).trip;

/** Brings in what was still on its way when a meeting broke off. Circle lets it arrive only once. */
export async function finishTrips(worker: Worker): Promise<void> {
  if (!worker.abroad) return;
  const last = (await recallList<Sent>("trips", worker.address)).at(-1);
  // LayerZero and Axelar deliver by themselves.
  if (last?.way !== "cctp") return;
  try {
    await land(await vouched(CHAINS[last.from].domain, last.hash, 1));
  } catch {
    // It has arrived already, or Circle needs a little longer.
  }
}
