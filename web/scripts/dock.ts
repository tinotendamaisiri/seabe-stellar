/**
 * Puts Seabe's dock on Stellar, where dollars land that LayerZero and Axelar
 * bring, and fills it with test dollars.
 *
 *   npx tsx scripts/dock.ts open 3    a new dock with 3 dollars in it
 */
import { readFileSync, writeFileSync } from "node:fs";
import { Address, BASE_FEE, contract, hash, Keypair, nativeToScVal, Networks, Operation, rpc, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { getAddress, pad } from "viem";
import { AXELAR, type ChainId, LAYERZERO, STELLAR_USDC } from "../src/lib/chains";

process.loadEnvFile(".env.local");

const FILE = "src/deployment.json";
const RPC_URL = "https://soroban-testnet.stellar.org";
const networkPassphrase = Networks.TESTNET;
const server = new rpc.Server(RPC_URL);
const keyOf = (name: string) => Keypair.fromSecret(process.env[`${name}_SECRET`]!);
const saved = () => JSON.parse(readFileSync(FILE, "utf8")) as Record<string, string>;

async function send(source: Keypair, operation: xdr.Operation) {
  const built = new TransactionBuilder(await server.getAccount(source.publicKey()), { fee: BASE_FEE, networkPassphrase })
    .setTimeout(60)
    .addOperation(operation)
    .build();
  const tx = await server.prepareTransaction(built);
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`${done.status}: ${sent.hash}`);
}

/** Tells the dock which contract on Ethereum to believe. Axelar writes addresses with capitals. */
export async function nameLane(id: ChainId, lane: `0x${string}`) {
  const [method, ...args] =
    id === "layerzero"
      ? ["set_layerzero", nativeToScVal(LAYERZERO.ethereum.id, { type: "u32" }), nativeToScVal(Buffer.from(pad(lane).slice(2), "hex"))]
      : ["set_axelar", nativeToScVal(AXELAR.ethereum.name), nativeToScVal(getAddress(lane))];
  await send(
    keyOf("DEPLOYER"),
    Operation.invokeContractFunction({ contract: saved().dock, function: method as string, args: args as xdr.ScVal[] }),
  );
}

async function open(dollars: number) {
  const [deployer, broker] = ["DEPLOYER", "BROKER"].map(keyOf);
  const wasm = readFileSync("contracts/dock.wasm");
  await send(deployer, Operation.uploadContractWasm({ wasm }));
  const config = {
    owner: deployer.publicKey(),
    token: STELLAR_USDC.contract,
    endpoint: LAYERZERO.stellar.endpoint,
    gateway: AXELAR.stellar.gateway,
  };
  const tx = await contract.Client.deploy(
    { config },
    { wasmHash: hash(wasm), networkPassphrase, rpcUrl: RPC_URL, publicKey: deployer.publicKey(), ...contract.basicNodeSigner(deployer, networkPassphrase) },
  );
  const { contractId } = (await tx.signAndSend()).result.options;
  const args = [new Address(broker.publicKey()).toScVal(), new Address(contractId).toScVal(), nativeToScVal(BigInt(dollars * 1e7), { type: "i128" })];
  await send(broker, Operation.invokeContractFunction({ contract: STELLAR_USDC.contract, function: "transfer", args }));
  writeFileSync(FILE, `${JSON.stringify({ ...saved(), dock: contractId }, null, 2)}\n`);
  console.log("dock", contractId);
}

const [step, dollars] = process.argv.slice(2);
if (step === "open") await open(Number(dollars));
