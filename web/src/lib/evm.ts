import { createPublicClient, createWalletClient, http, toHex } from "viem";
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts";
import { arcTestnet, sepolia } from "viem/chains";
import { type ChainId, CHAINS } from "./chains";
import { derived } from "./secrets";

export const known = { sepolia, layerzero: sepolia, axelar: sepolia, arc: arcTestnet };

const transportOf = (id: ChainId) => http(CHAINS[id].rpc, { retryCount: 4 });
export const reader = (id: ChainId) => createPublicClient({ chain: known[id], transport: transportOf(id) });
export const sender = (id: ChainId, account: PrivateKeyAccount) =>
  createWalletClient({ account, chain: known[id], transport: transportOf(id) });

/** An empty test network asks for almost no fee, and then drops what pays so little. So we pay a little more. */
const LEAST_FEES = { maxFeePerGas: 200_000_000n, maxPriorityFeePerGas: 20_000_000n };
export const feesOn = (id: ChainId) => (known[id] === sepolia ? LEAST_FEES : {});

/** An Ethereum key that only this server can work out, and always the same way. */
const evmKey = (purpose: string, about: string): PrivateKeyAccount =>
  privateKeyToAccount(toHex(derived(`evm:${purpose}`, about).rawSecretKey()));

/** Pays the network fees on the sending chain. It can't move anyone's money. */
export const relayer = () => evmKey("relayer", "");
/** Signs a worker's moves, which the contract holds against their rules. */
export const evmAgent = (worker: string) => evmKey("agent", worker);
