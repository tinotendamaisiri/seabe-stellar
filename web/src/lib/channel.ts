import { Address, contract, hash, Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import deployment from "../deployment.json";
import { depositAddress } from "./bridge";
import {
  ContractRefusal,
  fromUsd,
  inTurn,
  keyFor,
  NETWORK,
  read,
  RPC_URL,
  server,
  write,
} from "./chain";

/**
 * Paying by the token. A computer that uses AI tools holds a key of its own and
 * a payment channel on Stellar with a few dollars in it. As tokens are used, it
 * signs a new total every few seconds, which costs nothing. The channel can only
 * pay this family's pot, and never more than the last total that was signed.
 *
 * The channel is Stellar's own, used unchanged:
 * https://github.com/stellar-experimental/one-way-channel
 */

/** What a computer has signed for: its key, and everything it owes so far. */
export type Voucher = { key: string; total: string; signature: string };

/** About a day, in which the pot can still collect after the channel is closed. */
const NOTICE_LEDGERS = 17_280;

export type Channel = { address: string; balance: bigint; collected: bigint };

const saltFor = (planId: number, key: string) => hash(Buffer.from(`seabe:${planId}:${key}`));

/** The channel's address follows from who opens it, for which plan and which key. */
export function channelAddress(planId: number, key: string): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(NETWORK)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: new Address(deployment.sponsor).toScAddress(),
          salt: saltFor(planId, key),
        }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

/** The channel as it stands on Stellar, or null if it isn't open yet. */
export async function findChannel(planId: number, key: string): Promise<Channel | null> {
  const address = channelAddress(planId, key);
  const opened = await server.getContractInstance(address).then(
    () => true,
    () => false,
  );
  if (!opened) return null;
  const look = (method: string) => read<bigint>(method, {}, address);
  const [balance, collected] = await Promise.all([look("balance"), look("withdrawn")]);
  return { address, balance, collected };
}

/** Opens an empty channel from the sponsor's money to this plan's deposit address. */
export async function openChannel(planId: number, key: string): Promise<{ hash: string }> {
  const sponsor = keyFor("sponsor");
  const to = await depositAddress(planId);
  return inTurn("sponsor", async () => {
    const tx = await contract.Client.deploy(
      {
        token: deployment.usdc,
        from: sponsor.publicKey(),
        commitment_key: StrKey.decodeEd25519PublicKey(key),
        to,
        amount: 0n,
        refund_waiting_period: NOTICE_LEDGERS,
      },
      {
        wasmHash: deployment.channelHash,
        salt: saltFor(planId, key),
        networkPassphrase: NETWORK,
        rpcUrl: RPC_URL,
        publicKey: sponsor.publicKey(),
        ...contract.basicNodeSigner(sponsor, NETWORK),
      },
    );
    const sent = await tx.signAndSend();
    return { hash: sent.sendTransactionResponse!.hash };
  });
}

/** Whether the key really signed this total for this plan's channel. */
export async function isSigned(planId: number, { key, total, signature }: Voucher) {
  const message = await read<Buffer>(
    "prepare_commitment",
    { amount: BigInt(total) },
    channelAddress(planId, key),
  );
  return Keypair.fromPublicKey(key).verify(message, Buffer.from(signature, "hex"));
}

/** Brings what was signed for into the pot, all in one transaction. */
export async function collect(planId: number, { key, total, signature }: Voucher) {
  try {
    const { value, hash } = await write<bigint>("agent", "settle", {
      id: planId,
      channel: channelAddress(planId, key),
      total: BigInt(total),
      sig: Buffer.from(signature, "hex"),
    });
    return { dollars: fromUsd(value), hash };
  } catch (error) {
    // Already brought in by an earlier call with the same total.
    if (error instanceof ContractRefusal && error.code === "NothingToCollect") return null;
    throw error;
  }
}
