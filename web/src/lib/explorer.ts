const EXPLORER = "https://stellar.expert/explorer/testnet";

export const explorerTx = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const explorerContract = (id: string) => `${EXPLORER}/contract/${id}`;
export const explorerAccount = (id: string) => `${EXPLORER}/account/${id}`;
