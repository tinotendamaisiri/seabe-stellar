const ETHEREUM = {
    name: "Ethereum",
    chainId: 11155111,
    rpc: "https://ethereum-sepolia-rpc.publicnode.com",
    /** Circle's own number for the chain. */
    domain: 0,
    usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
    explorer: "https://sepolia.etherscan.io",
} as const;

/**
 * The ways that dollars can come to Stellar, and the chain each one starts on.
 * Seabe has a contract for each, which holds the same rules. Browsers use this too.
 */
export const CHAINS = {
  sepolia: { ...ETHEREUM, by: "CCTP" },
  layerzero: { ...ETHEREUM, by: "LayerZero" },
  axelar: { ...ETHEREUM, by: "Axelar" },
  arc: {
    name: "Arc",
    chainId: 5042002,
    rpc: "https://rpc.testnet.arc.io",
    domain: 26,
    usdc: "0x3600000000000000000000000000000000000000",
    explorer: "https://testnet.arcscan.app",
    by: "CCTP",
  },
} as const;
export type ChainId = keyof typeof CHAINS;
/** Circle's own way takes seconds, so it is the one that new accounts are set up for. */
export const USUAL: ChainId[] = ["sepolia", "arc"];
/** These lock the dollars on one side, and Seabe's dock pays them out on the other. */
export const isLane = (id: ChainId) => CHAINS[id].by !== "CCTP";

/** Burns dollars on one chain, so that they can be made again on another. The same address on all of them. */
export const MESSENGER = "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA";
/** On Stellar: makes the dollars again and passes them on to someone's account. */
export const FORWARDER = "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ";
/** Circle's test dollar on Stellar, which has 7 decimals there. */
export const STELLAR_USDC = {
  issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  contract: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
};

/** Where LayerZero and Axelar pick up and hand over messages. */
export const LAYERZERO = {
  ethereum: { endpoint: "0x6EDCE65403992e310A62460808c4b910D972f10f", id: 40161 },
  stellar: { endpoint: "CALTBA5S6GRJEHAXFP45LGGLKWWAF7HTZCPNUBUJF2HWWRRLQNV35AIV", id: 40600 },
} as const;
export const AXELAR = {
  ethereum: {
    gateway: "0xe432150cce91c13a887f7D836923d5597adD8E31",
    gasService: "0xbE406F0189A0B4cf3A05C286473D23791Dd44Cc6",
    name: "ethereum-sepolia",
  },
  stellar: { gateway: "CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3", name: "stellar-2026-q1-2" },
} as const;
