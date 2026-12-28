/** The chains tips can come from, and Circle's contracts on them. Browsers use this too. */
export const CHAINS = {
  sepolia: {
    name: "Ethereum",
    chainId: 11155111,
    rpc: "https://ethereum-sepolia-rpc.publicnode.com",
    /** Circle's own number for the chain. */
    domain: 0,
    usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
    explorer: "https://sepolia.etherscan.io",
  },
  arc: {
    name: "Arc",
    chainId: 5042002,
    rpc: "https://rpc.testnet.arc.io",
    domain: 26,
    usdc: "0x3600000000000000000000000000000000000000",
    explorer: "https://testnet.arcscan.app",
  },
} as const;
export type ChainId = keyof typeof CHAINS;

/** Burns dollars on one chain, so that they can be made again on another. The same address on all of them. */
export const MESSENGER = "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA";
/** On Stellar: makes the dollars again and passes them on to someone's account. */
export const FORWARDER = "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ";
/** Circle's test dollar on Stellar, which has 7 decimals there. */
export const STELLAR_USDC = {
  issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  contract: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
};
