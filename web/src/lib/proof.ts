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

/** Counts the moves on the chain itself, not in our own records. */
async function countOn(id: ChainId): Promise<Proof["chains"][number]> {
  const chain = reader(id);
  const address: Address = placeOf(id).route;
  const from = BigInt((route.since as Partial<Record<ChainId, number>>)[id] ?? 0);
  const last = await chain.getBlockNumber();
  const starts: bigint[] = [];
  for (let start = from; start <= last; start += BLOCKS) starts.push(start);
  const found = await Promise.all(
    starts.map((fromBlock) => {
      const end = fromBlock + BLOCKS - 1n;
      return chain.getLogs({ address, event: MOVED, fromBlock, toBlock: end < last ? end : last });
    }),
  );
  const moves = found.flat();
  return {
    ...{ id, name: CHAINS[id].name, by: CHAINS[id].by, url: `${CHAINS[id].explorer}/address/${address}`, moves: moves.length },
    people: new Set(moves.map(({ args }) => args.worker)).size,
    dollars: fromUnits(moves.reduce((sum, { args }) => sum + (args.amount ?? 0n), 0n)),
  };
}

/** A read from Stellar holds only so much at once. */
const AT_ONCE = 5;

export async function readProof(): Promise<Proof> {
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
