const EXPLORER = "https://stellar.expert/explorer/testnet";

export const explorerTx = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const explorerContract = (id: string) => `${EXPLORER}/contract/${id}`;
/** A wallet address as people recognise it: how it starts and how it ends. */
export const shortWallet = (id: string) => `${id.slice(0, 4)}…${id.slice(-4)}`;
export const explorerAccount = (id: string) => `${EXPLORER}/account/${id}`;
