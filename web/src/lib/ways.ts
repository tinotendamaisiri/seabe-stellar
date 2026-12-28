import { type Address, concat, formatEther, parseAbi, stringToHex, toHex } from "viem";
import deployment from "../deployment.json";
import route from "../route.json";
import { read } from "./chain";
import { type ChainId, CHAINS, type WayId, WAYS, WAYS_FROM } from "./chains";
import { reader } from "./evm";
import { recallList } from "./locker";
import { coinPrice } from "./market";
import { fromUsd } from "./money";
import { IRIS } from "./route";
import { toUnits } from "./terms";

/** One way to Stellar, as it is at this moment. All of it is read from whoever runs it, or measured. */
export type WayNow = {
  way: WayId;
  /** What is taken out of the dollars on the way. */
  taken: number;
  /** What the message costs in dollars. Seabe pays that, and not the worker. Null if it can't be told. */
  message: number | null;
  /** How long the latest journeys took, in the middle of them. Null if nobody has gone this way yet. */
  seconds: number | null;
  /** How the dollars get there. */
  how: string;
  /** Why it can't be used right now. */
  closed?: string;
};

const LANE = parseAbi(["function fee(bytes) view returns (uint256)"]);
/** Journeys to look back at. */
const LATEST = 5;

/** How long journeys over one way took lately. */
async function pace(way: WayId): Promise<number | null> {
  const lately = (await recallList<number>("paces", way)).slice(-LATEST).sort((a, b) => a - b);
  return lately[Math.floor(lately.length / 2)] ?? null;
}

async function ask<T>(path: string): Promise<T> {
  const reply = await fetch(`${IRIS}/${path}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!reply.ok) throw new Error(`Circle answered ${reply.status}`);
  return (await reply.json()) as T;
}

/** Circle's number for a move that it vouches for within seconds. */
const FAST = 1000;
const STELLAR = 27;

async function circle(from: ChainId, dollars: number): Promise<Omit<WayNow, "way" | "seconds">> {
  const [fees, { allowance }] = await Promise.all([
    ask<{ finalityThreshold: number; minimumFee: number }[]>(`burn/USDC/fees/${CHAINS[from].domain}/${STELLAR}`),
    ask<{ allowance: number }>("fastBurn/USDC/allowance"),
  ]);
  // Circle gives it in hundredths of a percent.
  const fee = fees.find(({ finalityThreshold }) => finalityThreshold === FAST)?.minimumFee;
  return {
    taken: (dollars * (fee ?? 0)) / 10_000,
    message: 0,
    how: "Circle, who issues the dollars, destroys them there and makes the same ones on Stellar",
    ...((fee === undefined || allowance < dollars) && { closed: "Circle isn't vouching for fast moves right now" }),
  };
}

async function lane(way: Exclude<WayId, "cctp">, dollars: number, account: string): Promise<Omit<WayNow, "way" | "seconds">> {
  const address = route.lanes[way] as Address;
  const message = concat([toHex(toUnits(dollars), { size: 8 }), stringToHex(account)]);
  const chain = reader("sepolia");
  const [fee, money, stock, ether] = await Promise.all([
    chain.readContract({ address, abi: LANE, functionName: "fee", args: [message] }),
    chain.getBalance({ address }),
    read<bigint>(deployment.usdc, "balance", { id: deployment.dock }).then(fromUsd),
    coinPrice("ETH").catch(() => null),
  ]);
  const closed =
    stock < dollars
      ? "Seabe's stock of dollars on Stellar is too small for this one"
      : money < fee
        ? "there is nothing left to pay for the message"
        : undefined;
  return {
    taken: 0,
    message: ether && Number(formatEther(fee)) * ether,
    how: `the dollars are locked there, ${WAYS[way]} brings word, and Seabe pays out as many from its own stock on Stellar`,
    ...(closed && { closed }),
  };
}

/** Everything an agent can know about the ways from one chain, right before it picks one. */
export const waysNow = (from: ChainId, dollars: number, account: string): Promise<WayNow[]> =>
  Promise.all(
    WAYS_FROM[from].map(async (way) => {
      try {
        const facts = way === "cctp" ? circle(from, dollars) : lane(way, dollars, account);
        const [seconds, rest] = await Promise.all([pace(way), facts]);
        return { way, seconds, ...rest };
      } catch (error) {
        console.error(error);
        return { way, seconds: null, taken: 0, message: null, how: "", closed: "it doesn't answer right now" };
      }
    }),
  );

/** The way to take when no AI answers: in time if there is one, and then the cheapest. */
export function cheapest(open: WayNow[], secondsLeft: number): WayNow {
  const cost = ({ taken, message }: WayNow) => taken + (message ?? Infinity);
  const isInTime = ({ seconds }: WayNow) => seconds !== null && seconds <= secondsLeft;
  return [...open].sort((a, b) => Number(isInTime(b)) - Number(isInTime(a)) || cost(a) - cost(b))[0];
}
