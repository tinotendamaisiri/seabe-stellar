import { Asset, type Keypair, Transaction } from "@stellar/stellar-sdk";
import { type Address, encodeAbiParameters, type Hex, keccak256 } from "viem";
import deployment from "../deployment.json";
import routing from "../route.json";
import { type ChainId, CHAINS, STELLAR_USDC } from "./chains";
import { NETWORK } from "./network";
import { ethereumKey } from "./terms";

/**
 * Money on its way out, to a wallet that its owner names. This part runs on
 * the owner's device: it reads what it is asked to sign, and refuses anything
 * but the amount and the wallet that they typed.
 */
export type Leaving = {
  ticket: string;
  /** What leaves their account on Stellar. */
  transaction?: string;
  /** What leaves their accounts on other chains, in millionths. */
  parts: Part[];
};
export type Part = { id: ChainId; amount: string; until: string; salt: Hex };
export type Left = { dollars: number; links: string[]; isComing: boolean };

export const DOLLAR = new Asset("USDC", STELLAR_USDC.issuer);
export const TIP_DOLLAR = new Asset("TUSD", deployment.issuer);
export const senders = routing.senders as Partial<Record<ChainId, Address>>;

const REFUSED = "This isn’t what you asked for, so nothing was signed.";
/** Stellar counts in ten-millionths, and writes amounts with a point. */
const unitsOf = (amount: string) => BigInt(Math.round(Number(amount) * 1e7));

/**
 * What a transaction takes from its owner, or null if it does anything else. A
 * tip dollar goes to the broker only if the same transaction pays the wallet as
 * much in Circle's dollars.
 */
export function takenBy({ source, operations }: Transaction, to: string): bigint | null {
  let taken = 0n;
  let paid = 0n;
  for (const operation of operations) {
    if (operation.type !== "payment") return null;
    const { destination, asset, amount } = operation;
    const from = operation.source ?? source;
    if (from === source) taken += unitsOf(amount);
    if (destination === to && asset.equals(DOLLAR)) paid += unitsOf(amount);
    else if (from !== source || destination !== deployment.broker || !asset.equals(TIP_DOLLAR)) return null;
  }
  return taken === paid ? taken : null;
}

export async function approveLeaving(
  key: Keypair,
  { to, dollars }: { to: string; dollars: number },
  { transaction, parts }: Leaving,
): Promise<{ signature?: string; signatures: Hex[] }> {
  let total = parts.reduce((sum, { amount }) => sum + BigInt(amount) * 10n, 0n);
  let signature: string | undefined;
  if (transaction) {
    const tx = new Transaction(transaction, NETWORK);
    const taken = tx.source === key.publicKey() ? takenBy(tx, to) : null;
    if (taken === null) throw new Error(REFUSED);
    total += taken;
    signature = Buffer.from(key.sign(tx.hash())).toString("base64");
  }
  if (total !== BigInt(Math.round(dollars * 1e7))) throw new Error(REFUSED);

  const mine = ethereumKey(key);
  const signatures = await Promise.all(
    parts.map(({ id, amount, until, salt }) =>
      mine.signTypedData({
        domain: { name: "USDC", version: "2", chainId: CHAINS[id].chainId, verifyingContract: CHAINS[id].usdc },
        types: {
          ReceiveWithAuthorization: [
            { name: "from", type: "address" },
            { name: "to", type: "address" },
            { name: "value", type: "uint256" },
            { name: "validAfter", type: "uint256" },
            { name: "validBefore", type: "uint256" },
            { name: "nonce", type: "bytes32" },
          ],
        },
        primaryType: "ReceiveWithAuthorization",
        message: {
          from: mine.address,
          to: senders[id]!,
          value: BigInt(amount),
          validAfter: 0n,
          validBefore: BigInt(until),
          // The wallet is in here, so our contract can't pay any other one.
          nonce: keccak256(encodeAbiParameters([{ type: "string" }, { type: "bytes32" }], [to, salt])),
        },
      }),
    ),
  );
  return { ...(signature && { signature }), signatures };
}
