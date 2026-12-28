/** Puts a second Seabe on Stellar that buys with Circle's dollars, which is what arrives from other chains. */
import { readFileSync, writeFileSync } from "node:fs";
import { Address, Asset, BASE_FEE, contract, hash, Keypair, nativeToScVal, Networks, Operation, rpc, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { STELLAR_USDC } from "../src/lib/chains";

process.loadEnvFile(".env.local");

const RPC_URL = "https://soroban-testnet.stellar.org";
/** Small, because people move cents in the test. */
const MIN_ORDER = 0.25;
const networkPassphrase = Networks.TESTNET;
const server = new rpc.Server(RPC_URL);
const [deployer, broker] = ["DEPLOYER", "BROKER"].map((name) => Keypair.fromSecret(process.env[`${name}_SECRET`]!));

const asset = new Asset("USDC", STELLAR_USDC.issuer);
if (asset.contractId(networkPassphrase) !== STELLAR_USDC.contract) throw new Error("Not Circle's dollar");

async function send(source: Keypair, operation: xdr.Operation, isContractCall: boolean) {
  const built = new TransactionBuilder(await server.getAccount(source.publicKey()), { fee: BASE_FEE, networkPassphrase })
    .setTimeout(60)
    .addOperation(operation)
    .build();
  const tx = isContractCall ? await server.prepareTransaction(built) : built;
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`${done.status}: ${sent.hash}`);
}

await send(broker, Operation.changeTrust({ asset }), false);
const wasm = readFileSync("contracts/seabe.wasm");
await send(deployer, Operation.uploadContractWasm({ wasm }), true);
const config = {
  token: STELLAR_USDC.contract,
  broker: broker.publicKey(),
  min_order: BigInt(MIN_ORDER * 10_000_000),
  max_price_age: 3600n,
};
const tx = await contract.Client.deploy(
  { config },
  { wasmHash: hash(wasm), networkPassphrase, rpcUrl: RPC_URL, publicKey: deployer.publicKey(), ...contract.basicNodeSigner(deployer, networkPassphrase) },
);
const { contractId } = (await tx.signAndSend()).result.options;

// The broker promises to buy shares back, so workers can sell at any time.
const { sequence } = await server.getLatestLedger();
const approve = Operation.invokeContractFunction({
  contract: STELLAR_USDC.contract,
  function: "approve",
  args: [
    new Address(broker.publicKey()).toScVal(),
    new Address(contractId).toScVal(),
    nativeToScVal(1_000_000n * 10_000_000n, { type: "i128" }),
    nativeToScVal(sequence + 3_000_000, { type: "u32" }),
  ],
});
await send(broker, approve, true);
const file = "src/deployment.json";
writeFileSync(file, `${JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), abroad: contractId, usdc: STELLAR_USDC.contract }, null, 2)}\n`);
console.log("abroad", contractId);
