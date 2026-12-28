import { type Address, createPublicClient, createWalletClient, fallback, http, toHex } from "viem";
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts";
import { arcTestnet, sepolia } from "viem/chains";
import { derived } from "./secrets";

/** The chains tips can come from. Circle uses the same addresses for its transfer contracts on all of them. */
export const CHAINS = {
  sepolia: {
    name: "Ethereum",
    chain: sepolia,
    rpc: ["https://ethereum-sepolia-rpc.publicnode.com"],
    domain: 0,
    usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" as Address,
    explorer: "https://sepolia.etherscan.io",
  },
  arc: {
    name: "Arc",
    chain: arcTestnet,
    rpc: ["https://rpc.testnet.arc.io"],
    domain: 26,
    usdc: "0x3600000000000000000000000000000000000000" as Address,
    explorer: "https://testnet.arcscan.app",
  },
} as const;
export type ChainId = keyof typeof CHAINS;

const transportOf = (id: ChainId) => fallback(CHAINS[id].rpc.map((url) => http(url, { retryCount: 4 })));
export const reader = (id: ChainId) => createPublicClient({ chain: CHAINS[id].chain, transport: transportOf(id) });
export const sender = (id: ChainId, account: PrivateKeyAccount) =>
  createWalletClient({ account, chain: CHAINS[id].chain, transport: transportOf(id) });

/** An Ethereum key that only this server can work out, and always the same way. */
const evmKey = (purpose: string, about: string): PrivateKeyAccount =>
  privateKeyToAccount(toHex(derived(`evm:${purpose}`, about).rawSecretKey()));

/** Pays the network fees on the sending chain. It can't move anyone's money. */
export const relayer = () => evmKey("relayer", "");
/** Signs a worker's moves, which the contract holds against their rules. */
export const evmAgent = (worker: string) => evmKey("agent", worker);
