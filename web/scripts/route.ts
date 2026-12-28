/** Compiles SeabeRoute, puts it on each chain that tips come from, and writes src/route.json. */
import { readFileSync, writeFileSync } from "node:fs";
import { StrKey } from "@stellar/stellar-sdk";
import { type Hex, toHex } from "viem";
import { type ChainId, CHAINS, FORWARDER, MESSENGER } from "../src/lib/chains";
import { reader, relayer, sender } from "../src/lib/evm";
import { compile } from "./compile";

process.loadEnvFile(".env.local");

const { abi, bytecode } = compile();

const file = "src/route.json";
type Saved = { routes: Partial<Record<ChainId, Hex>>; since: Partial<Record<ChainId, number>> };
const { routes: known, since } = ((): Saved => {
  try {
    return { since: {}, ...JSON.parse(readFileSync(file, "utf8")) };
  } catch {
    return { routes: {}, since: {} };
  }
})();
const write = () => writeFileSync(file, `${JSON.stringify({ routes: known, since, abi }, null, 2)}\n`);
write();

for (const id of process.argv.slice(2) as ChainId[]) {
  const hash = await sender(id, relayer()).deployContract({
    abi,
    bytecode,
    args: [CHAINS[id].usdc, MESSENGER, toHex(StrKey.decodeContract(FORWARDER))],
  });
  const { contractAddress, status, blockNumber } = await reader(id).waitForTransactionReceipt({ hash });
  if (status !== "success" || !contractAddress) throw new Error(`${id}: ${hash} failed`);
  known[id] = contractAddress;
  since[id] = Number(blockNumber);
  write();
  console.log(id, contractAddress);
}
