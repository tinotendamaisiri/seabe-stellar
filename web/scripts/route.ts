/**
 * Puts Seabe's contract on the chains that tips come from and writes src/route.json.
 *
 *   npx tsx scripts/route.ts sepolia arc         with Circle's CCTP
 *   npx tsx scripts/route.ts layerzero axelar    with a lane of our own, once scripts/dock.ts has run
 */
import { readFileSync, writeFileSync } from "node:fs";
import { StrKey } from "@stellar/stellar-sdk";
import { type Abi, type Address, type Hex, parseEther, toHex } from "viem";
import { AXELAR, type ChainId, CHAINS, FORWARDER, isLane, LAYERZERO, MESSENGER } from "../src/lib/chains";
import { feesOn, reader, relayer, sender } from "../src/lib/evm";
import { compile } from "./compile";
import { nameLane } from "./dock";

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

/** What a lane has to pay LayerZero or Axelar with. */
const FEES = parseEther("0.008");

async function put(id: ChainId, code: { abi: Abi; bytecode: Hex }, args: unknown[]) {
  const hash = await sender(id, relayer()).deployContract({ ...code, ...feesOn(id), args });
  const { contractAddress, status, blockNumber } = await reader(id).waitForTransactionReceipt({ hash });
  if (status !== "success" || !contractAddress) throw new Error(`${id}: ${hash} failed`);
  return { address: contractAddress, block: Number(blockNumber) };
}

/** Puts up a contract that sends word through LayerZero or Axelar instead of Circle. */
async function openLane(id: ChainId): Promise<{ address: Address; abi: Abi }> {
  const { dock } = JSON.parse(readFileSync("src/deployment.json", "utf8")) as { dock: string };
  const { usdc } = CHAINS[id];
  const code = compile("Lanes.sol", id === "layerzero" ? "LayerZeroLane" : "AxelarLane");
  const { gateway, gasService } = AXELAR.ethereum;
  const args =
    id === "layerzero"
      ? [usdc, LAYERZERO.ethereum.endpoint, toHex(StrKey.decodeContract(dock))]
      : [usdc, gateway, gasService, AXELAR.stellar.name, dock];
  return { abi: code.abi, address: (await put(id, code, args)).address };
}

for (const id of process.argv.slice(2) as ChainId[]) {
  const lane = isLane(id) ? await openLane(id) : null;
  const args = [CHAINS[id].usdc, lane?.address ?? MESSENGER, toHex(StrKey.decodeContract(FORWARDER))];
  const { address, block } = await put(id, { abi, bytecode }, args);
  if (lane) {
    const wallet = sender(id, relayer());
    const call = { address: lane.address, abi: lane.abi, functionName: "open", args: [address], ...feesOn(id) };
    await reader(id).waitForTransactionReceipt({ hash: await wallet.writeContract(call) });
    const hash = await wallet.sendTransaction({ to: lane.address, value: FEES, ...feesOn(id) });
    await reader(id).waitForTransactionReceipt({ hash });
    await nameLane(id, lane.address);
  }
  known[id] = address;
  since[id] = block;
  write();
  console.log(id, address, lane ? `lane ${lane.address}` : "");
}
