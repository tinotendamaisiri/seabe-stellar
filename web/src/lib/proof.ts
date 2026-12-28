import { unstable_cache } from "next/cache";
import { type Abi, type Address, parseEventLogs } from "viem";
import route from "../route.json";
import { type ChainId, CHAINS, type WayId, WAYS_FROM } from "./chains";
import { reader } from "./evm";
import { feeEach } from "./fees";
import { recall, recallList } from "./locker";
import { open } from "./route";
import { fromUnits } from "./terms";
import type { MeetingView, Minutes, Popularity, Proof, Row, Trip } from "./types";
import type { Worker } from "./workers";

/** `way` is set for our first contracts, which had one each. The ones of today write it down with every move. */
type Contract = { chain: ChainId; address: Address; since: number; way?: WayId };
const contracts: Contract[] = [
  ...open.map((chain) => ({ chain, ...route.contracts[chain] }) as Contract),
  ...(route.earlier as Contract[]),
];
/** What those first contracts wrote down for a move. */
const EARLIER = [
  {
    type: "event",
    name: "Moved",
    inputs: [
      { name: "worker", type: "address", indexed: true },
      { name: "decision", type: "bytes32", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
      { name: "account", type: "string", indexed: false },
    ],
  },
] as const;

/** Public nodes answer for only so many blocks at a time. */
const BLOCKS = 9_000n;
const NEWEST = 3n;

type Found = { worker: Address; units: string; way: WayId };

async function movesIn({ chain, address, way }: Contract, fromBlock: bigint, toBlock: bigint): Promise<Found[]> {
  const logs = await reader(chain).getLogs({ address, fromBlock, toBlock });
  const moves = parseEventLogs({ abi: way ? EARLIER : (route.abi as Abi), eventName: "Moved", logs });
  return moves.map(({ args }) => {
    const { worker, amount, way: number } = args as unknown as { worker: Address; amount: bigint; way?: number };
    return { worker, units: String(amount), way: way ?? WAYS_FROM[chain][number!] };
  });
}

/** Old blocks never change, so nobody has to ask for them twice. */
const oldMovesIn = unstable_cache(
  (contract: Contract, from: number) => movesIn(contract, BigInt(from), BigInt(from) + BLOCKS - 1n),
  ["moves-2"],
);

/** Reads the moves from the chain itself, not from our own records. */
async function movesOf(contract: Contract): Promise<Found[]> {
  // The next node we ask may not have the very newest blocks yet.
  const last = (await reader(contract.chain).getBlockNumber()) - NEWEST;
  const starts: bigint[] = [];
  for (let start = BigInt(contract.since); start <= last; start += BLOCKS) starts.push(start);
  const found = await Promise.all(
    starts.map((start) =>
      start + BLOCKS <= last ? oldMovesIn(contract, Number(start)) : movesIn(contract, start, last),
    ),
  );
  return found.flat();
}

/** What one contract carried, for each of its ways that was used. */
function countOf({ chain, address, way: only }: Contract, moves: Found[]): Proof["contracts"] {
  return WAYS_FROM[chain].flatMap((way) => {
    const mine = moves.filter((move) => move.way === way);
    if (mine.length === 0) return [];
    return {
      ...{ url: `${CHAINS[chain].explorer}/address/${address}`, from: chain, way, moves: mine.length },
      dollars: fromUnits(mine.reduce((sum, { units }) => sum + BigInt(units), 0n)),
      ...(only && { isEarlier: true as const }),
    };
  });
}

/** Our first records kept the chain and the way as one name. */
function asNow({ from, way, ...trip }: Trip): Trip {
  const old = from as string;
  const isLane = old === "layerzero" || old === "axelar";
  return { ...trip, from: isLane ? "sepolia" : from, way: way ?? (isLane ? (old as WayId) : "cctp") };
}

/** The journeys that one evening's money made. */
function rowsOf(meeting: MeetingView | null): Row[] {
  if (!meeting) return [];
  const { id, minutes, bought, trips = [] } = meeting;
  const { seats } = JSON.parse(minutes) as Minutes;
  return trips.map(asNow).map(({ who, name: _, isLate: __, ...trip }) => {
    const { work, place } = seats.find((seat) => seat.who === who)!;
    const part = bought?.parts.find((p) => p.who === who);
    return {
      ...trip,
      ...{ id: `${id}:${who}:${trip.from}`, work, city: place.city, country: place.country, wallet: who },
      ...(bought && part && { share: { name: bought.share.name, dollars: part.amount, url: bought.abroadUrl ?? bought.url, fee: feeEach(bought) } }),
    };
  });
}

/** The journeys of one person's own money, read at this moment, so that tonight's is among them. */
export async function readOwn({ address, street }: Pick<Worker, "address" | "street">): Promise<Row[]> {
  const meetings = await recall<MeetingView>("meeting", await recallList<string>("meetings", street));
  return meetings.flatMap(rowsOf).filter(({ wallet }) => wallet === address).reverse();
}

/** A read from Stellar holds only so much at once. */
const AT_ONCE = 5;

/** Read again from the chains at most once a minute, however many people look. */
export const readProof = unstable_cache(collectProof, ["proof-2"], { revalidate: 60 });

async function collectProof(): Promise<Proof> {
  const ids = [...new Set(await recallList<string>("trips", "all"))];
  const groups = Array.from({ length: Math.ceil(ids.length / AT_ONCE) }, (_, i) => ids.slice(i * AT_ONCE, (i + 1) * AT_ONCE));
  const [meetings, moves] = await Promise.all([
    Promise.all(groups.map((group) => recall<MeetingView>("meeting", group))).then((all) => all.flat()),
    Promise.all(contracts.map(movesOf)),
  ]);
  const rows = meetings.flatMap(rowsOf);
  return {
    rows: rows.reverse(),
    contracts: contracts.flatMap((contract, i) => countOf(contract, moves[i])),
    accounts: new Set(moves.flat().map(({ worker }) => worker)).size,
    shares: popular(rows),
  };
}

/** The shares that people bought together, with the most wanted one first. */
function popular(rows: Row[]): Popularity[] {
  const found = new Map<string, Popularity & { wallets: Set<string> }>();
  for (const { wallet, share } of rows) {
    if (!share) continue;
    const { name, dollars, url } = share;
    const one = found.get(name) ?? { name, url, people: 0, dollars: 0, wallets: new Set<string>() };
    found.set(name, { ...one, dollars: one.dollars + dollars, wallets: one.wallets.add(wallet) });
  }
  return [...found.values()]
    .map(({ wallets, ...one }) => ({ ...one, people: wallets.size }))
    .sort((a, b) => b.people - a.people);
}
