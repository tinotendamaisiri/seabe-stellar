import { unstable_cache } from "next/cache";
import { type Address, parseAbiItem } from "viem";
import route from "../route.json";
import { type ChainId, CHAINS } from "./chains";
import { reader } from "./evm";
import { recall, recallList } from "./locker";
import { open, placeOf } from "./route";
import { fromUnits } from "./terms";
import type { MeetingView, Minutes, Trip } from "./types";

/** One journey of someone's dollars, as judges can look it up. No names. */
export type Row = {
  id: string;
  work: string;
  city: string;
  country: string;
  wallet: string;
  dollars: number;
  from: ChainId;
  sent: string;
  landed?: string;
  refused?: Trip["refused"];
  share?: { name: string; dollars: number; url: string };
};

export type Proof = {
  rows: Row[];
  /** What Seabe's contracts themselves have on record, by chain. */
  chains: { id: ChainId; name: string; by: string; url: string; moves: number; people: number; dollars: number }[];
};

const MOVED = parseAbiItem(
  "event Moved(address indexed worker, bytes32 indexed decision, uint256 amount, string account)",
);
/** Public nodes answer for only so many blocks at a time. */
const BLOCKS = 9_000n;
const NEWEST = 3n;

type Found = { worker: Address; units: string };

async function movesIn(id: ChainId, fromBlock: bigint, toBlock: bigint): Promise<Found[]> {
  const logs = await reader(id).getLogs({ address: placeOf(id).route, event: MOVED, fromBlock, toBlock });
  return logs.map(({ args }) => ({ worker: args.worker!, units: String(args.amount) }));
}

/** Old blocks never change, so nobody has to ask for them twice. */
const oldMovesIn = unstable_cache(
  (id: ChainId, route: Address, from: number) => movesIn(id, BigInt(from), BigInt(from) + BLOCKS - 1n),
  ["moves"],
);

/** Counts the moves on the chain itself, not in our own records. */
async function countOn(id: ChainId): Promise<Proof["chains"][number]> {
  const address: Address = placeOf(id).route;
  const from = BigInt((route.since as Partial<Record<ChainId, number>>)[id] ?? 0);
  // The next node we ask may not have the very newest blocks yet.
  const last = (await reader(id).getBlockNumber()) - NEWEST;
  const starts: bigint[] = [];
  for (let start = from; start <= last; start += BLOCKS) starts.push(start);
  const found = await Promise.all(
    starts.map((start) =>
      start + BLOCKS <= last ? oldMovesIn(id, address, Number(start)) : movesIn(id, start, last),
    ),
  );
  const moves = found.flat();
  return {
    ...{ id, name: CHAINS[id].name, by: CHAINS[id].by, url: `${CHAINS[id].explorer}/address/${address}`, moves: moves.length },
    people: new Set(moves.map(({ worker }) => worker)).size,
    dollars: fromUnits(moves.reduce((sum, { units }) => sum + BigInt(units), 0n)),
  };
}

/** A read from Stellar holds only so much at once. */
const AT_ONCE = 5;

/** Read again from the chains at most once a minute, however many people look. */
export const readProof = unstable_cache(collectProof, ["proof"], { revalidate: 60 });

async function collectProof(): Promise<Proof> {
  const ids = [...new Set(await recallList<string>("trips", "all"))];
  const groups = Array.from({ length: Math.ceil(ids.length / AT_ONCE) }, (_, i) => ids.slice(i * AT_ONCE, (i + 1) * AT_ONCE));
  const [meetings, chains] = await Promise.all([
    Promise.all(groups.map((group) => recall<MeetingView>("meeting", group))).then((all) => all.flat()),
    Promise.all(open.map(countOn)),
  ]);
  const rows = meetings.flatMap((meeting) => {
    if (!meeting) return [];
    const { id, minutes, bought, trips = [] } = meeting;
    const { seats } = JSON.parse(minutes) as Minutes;
    return trips.map(({ who, name: _, isLate: __, ...trip }): Row => {
      const { work, place } = seats.find((seat) => seat.who === who)!;
      const part = bought?.parts.find((p) => p.who === who);
      return {
        ...trip,
        ...{ id: `${id}:${who}:${trip.from}`, work, city: place.city, country: place.country, wallet: who },
        ...(bought && part && { share: { name: bought.share.name, dollars: part.amount, url: bought.abroadUrl ?? bought.url } }),
      };
    });
  });
  return { rows: rows.reverse(), chains };
}
