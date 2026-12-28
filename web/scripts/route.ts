/**
 * Puts Seabe's contract on the chains that tips are paid out on and writes src/route.json.
 * On Ethereum it puts up our lanes for LayerZero and Axelar too, once scripts/dock.ts has run.
 *
 *   npx tsx scripts/route.ts sepolia arc
 *
 * With --send it only puts up the contract that sends people's money out:
 *
 *   npx tsx scripts/route.ts --send sepolia arc
 */
import { readFileSync, writeFileSync } from "node:fs";
import { StrKey } from "@stellar/stellar-sdk";
import { type Abi, type Address, type Hex, parseEther, toHex } from "viem";
import { AXELAR, type ChainId, CHAINS, FORWARDER, LAYERZERO, MESSENGER, type WayId, WAYS_FROM } from "../src/lib/chains";
import { feesOn, reader, relayer, sender } from "../src/lib/evm";
import { compile } from "./compile";
import { nameLane } from "./dock";

process.loadEnvFile(".env.local");

const { abi, bytecode } = compile();

type Lane = Exclude<WayId, "cctp">;
type Placed = { address: Address; since: number };
/** Contracts from before, whose moves still count. Each of them had one way only. */
type Earlier = Placed & { chain: ChainId; way: WayId };
type Saved = {
  contracts: Partial<Record<ChainId, Placed>>;
  lanes: Partial<Record<Lane, Address>>;
  earlier: Earlier[];
  /** Sends someone's own dollars to a wallet that they name. */
  senders: Partial<Record<ChainId, Address>>;
};
const file = "src/route.json";
const saved: Saved = JSON.parse(readFileSync(file, "utf8"));
const write = () => writeFileSync(file, `${JSON.stringify({ ...saved, abi }, null, 2)}\n`);

/** What a lane has to pay LayerZero or Axelar with. */
const FEES = parseEther("0.004");

async function put(id: ChainId, code: { abi: Abi; bytecode: Hex }, args: unknown[]): Promise<Placed> {
  const hash = await sender(id, relayer()).deployContract({ ...code, ...feesOn(id), args });
  const { contractAddress, status, blockNumber } = await reader(id).waitForTransactionReceipt({ hash });
  if (status !== "success" || !contractAddress) throw new Error(`${id}: ${hash} failed`);
  return { address: contractAddress, since: Number(blockNumber) };
}

const codeOf = (lane: Lane) => compile("Lanes.sol", lane === "layerzero" ? "LayerZeroLane" : "AxelarLane");

/** Puts up a contract that sends word through LayerZero or Axelar, where Circle's would burn the dollars. */
async function putLane(id: ChainId, lane: Lane): Promise<Address> {
  const { dock } = JSON.parse(readFileSync("src/deployment.json", "utf8")) as { dock: string };
  const { usdc } = CHAINS[id];
  const { gateway, gasService } = AXELAR.ethereum;
  const args =
    lane === "layerzero"
      ? [usdc, LAYERZERO.ethereum.endpoint, toHex(StrKey.decodeContract(dock))]
      : [usdc, gateway, gasService, AXELAR.stellar.name, dock];
  return (await put(id, codeOf(lane), args)).address;
}

/** Lets only Seabe's contract use the lane, gives it what the messages cost, and has the dock believe it. */
async function openLane(id: ChainId, lane: Lane, address: Address, route: Address) {
  const wallet = sender(id, relayer());
  const done = async (hash: Hex) => {
    const { status } = await reader(id).waitForTransactionReceipt({ hash });
    if (status !== "success") throw new Error(`${id}: ${hash} failed`);
  };
  await done(await wallet.writeContract({ address, abi: codeOf(lane).abi, functionName: "open", args: [route], ...feesOn(id) }));
  await done(await wallet.sendTransaction({ to: address, value: FEES, ...feesOn(id) }));
  await nameLane(lane, address);
}

const isSend = process.argv.includes("--send");
for (const id of process.argv.slice(2).filter((arg) => arg !== "--send") as ChainId[]) {
  if (isSend) {
    const args = [CHAINS[id].usdc, MESSENGER, toHex(StrKey.decodeContract(FORWARDER))];
    const { address } = await put(id, compile("SeabeSend.sol", "SeabeSend"), args);
    saved.senders = { ...saved.senders, [id]: address };
    write();
    console.log(id, address);
    continue;
  }
  const carriers: Address[] = [];
  for (const way of WAYS_FROM[id]) carriers.push(way === "cctp" ? MESSENGER : await putLane(id, way));
  const placed = await put(id, { abi, bytecode }, [CHAINS[id].usdc, carriers, toHex(StrKey.decodeContract(FORWARDER))]);
  for (const [i, way] of WAYS_FROM[id].entries()) {
    if (way === "cctp") continue;
    await openLane(id, way, carriers[i], placed.address);
    saved.lanes[way] = carriers[i];
  }
  saved.contracts[id] = placed;
  write();
  console.log(id, placed.address, ...carriers);
}
