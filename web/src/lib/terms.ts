import type { Keypair } from "@stellar/stellar-sdk";
import { type Address, concat, type Hex, keccak256, parseSignature, stringToBytes } from "viem";
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts";
import routing from "../route.json";
import { type ChainId, CHAINS } from "./chains";

/**
 * What a worker and their agent sign for the chains that tips come from. It
 * runs on the worker's device too, so there are no secrets of ours in here.
 */

const contracts = routing.contracts as Partial<Record<ChainId, { address: Address }>>;

/** The worker's key on Ethereum and its relatives. It comes from their Stellar key, so one login opens both. */
export const ethereumKey = (key: Keypair): PrivateKeyAccount =>
  privateKeyToAccount(keccak256(concat([stringToBytes("seabe: my key on Ethereum"), key.rawSecretKey()])));

/** Dollars there have 6 decimals. */
export const toUnits = (dollars: number) => BigInt(Math.round(dollars * 1e6));
export const fromUnits = (units: bigint) => Number(units) / 1e6;

type Place = { chainId: number; route: Address };
const domainOf = ({ chainId, route }: Place) =>
  ({ name: "Seabe", version: "1", chainId, verifyingContract: route }) as const;

export type RouteRules = { worker: Address; agent: Address; dailyMax: bigint; account: string; version: number };

export const signRules = (key: PrivateKeyAccount, place: Place, message: RouteRules): Promise<Hex> =>
  key.signTypedData({
    domain: domainOf(place),
    types: {
      Rules: [
        { name: "worker", type: "address" },
        { name: "agent", type: "address" },
        { name: "dailyMax", type: "uint64" },
        { name: "account", type: "string" },
        { name: "version", type: "uint32" },
      ],
    },
    primaryType: "Rules",
    message,
  });

/** `way` is the number that the contract gives to whoever carries the dollars. */
export type Move = { worker: Address; amount: bigint; decision: Hex; way: number };

export const signMove = (agent: PrivateKeyAccount, place: Place, message: Move): Promise<Hex> =>
  agent.signTypedData({
    domain: domainOf(place),
    types: {
      Move: [
        { name: "worker", type: "address" },
        { name: "amount", type: "uint256" },
        { name: "decision", type: "bytes32" },
        { name: "way", type: "uint8" },
      ],
    },
    primaryType: "Move",
    message,
  });

/** Lets Seabe's contract, and nobody else, take what the rules allow. It costs the worker no network fee. */
export async function signAllowance(
  key: PrivateKeyAccount,
  { chainId, route }: Place,
  dollar: Address,
  { value, deadline, nonce }: { value: bigint; deadline: bigint; nonce: bigint },
) {
  const signature = await key.signTypedData({
    domain: { name: "USDC", version: "2", chainId, verifyingContract: dollar },
    types: {
      Permit: [
        { name: "owner", type: "address" },
        { name: "spender", type: "address" },
        { name: "value", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "Permit",
    message: { owner: key.address, spender: route, value, nonce, deadline },
  });
  const { r, s, yParity } = parseSignature(signature);
  return { value, deadline, r, s, v: 27 + yParity };
}

/** What someone signed on their own device, once, for one chain. */
export type Signed = {
  /** Seabe's contract at the time. The signatures are for no other one. */
  route: Address;
  rules: { dailyMax: string; account: string; version: number; signature: Hex };
  allowance: { value: string; deadline: string; v: number; r: Hex; s: Hex };
};

/** The agent's key, and for each chain which version of the rules comes next and how many permits were used. */
export type Terms = { agent: Address; next: Partial<Record<ChainId, { version: number; nonce: string }>> };

/** Far enough away: the rules hold back the agent, not the clock. */
const FOREVER = 2n ** 40n;
/** More than anyone could be tipped here. The contract still moves no more a day than the rules say. */
const PLENTY = toUnits(1_000_000);

/** Signs the same rules for every chain that tips come from. */
export async function signAbroad(key: Keypair, dailyMax: number, { agent, next }: Terms): Promise<Abroad> {
  const mine = ethereumKey(key);
  const account = key.publicKey();
  const signed = await Promise.all(
    Object.entries(next).map(async ([name, { version, nonce }]) => {
      const id = name as ChainId;
      const place = { chainId: CHAINS[id].chainId, route: contracts[id]!.address };
      const rules = { worker: mine.address, agent, dailyMax: toUnits(dailyMax), account, version };
      const [signature, { value, deadline, ...rest }] = await Promise.all([
        signRules(mine, place, rules),
        signAllowance(mine, place, CHAINS[id].usdc, { value: PLENTY, deadline: FOREVER, nonce: BigInt(nonce) }),
      ]);
      return [
        id,
        {
          route: place.route,
          rules: { dailyMax: String(rules.dailyMax), account, version, signature },
          allowance: { value: String(value), deadline: String(deadline), ...rest },
        },
      ] as const;
    }),
  );
  return { address: mine.address, signed: Object.fromEntries(signed) };
}

/** A worker's account on Ethereum and its relatives, with the rules they signed for each. */
export type Abroad = { address: Address; signed: Partial<Record<ChainId, Signed>> };

/** What someone signed for the contract that Seabe has on a chain now. */
export const signedFor = (id: ChainId, abroad?: Abroad): Signed | undefined => {
  const signed = abroad?.signed[id];
  return signed && signed.route === contracts[id]?.address ? signed : undefined;
};
/** Whether their signatures are good for every chain. */
export const isSigned = (abroad?: Abroad): boolean =>
  Object.keys(contracts).every((id) => signedFor(id as ChainId, abroad));
