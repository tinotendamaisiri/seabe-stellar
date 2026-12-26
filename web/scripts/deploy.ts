/**
 * Puts a fresh Seabe on Stellar's test network: a test dollar, the contract,
 * and the broker's first report. Needs funded DEPLOYER_, ISSUER_, SPONSOR_,
 * BROKER_ and AGENT_SECRET in .env.local.
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  Asset,
  BASE_FEE,
  contract,
  hash,
  Keypair,
  Networks,
  Operation,
  rpc,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

process.loadEnvFile(".env.local");

const server = new rpc.Server("https://soroban-testnet.stellar.org");
const key = (name: string) => Keypair.fromSecret(process.env[`${name}_SECRET`]!);
const [deployer, issuer, sponsor, broker, agent] = [
  "DEPLOYER",
  "ISSUER",
  "SPONSOR",
  "BROKER",
  "AGENT",
].map(key);

async function send(source: Keypair, op: xdr.Operation, isSoroban = false) {
  const account = await server.getAccount(source.publicKey());
  let tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(60)
    .build();
  if (isSoroban) tx = await server.prepareTransaction(tx);
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  if (sent.status !== "PENDING") throw new Error(`Not accepted: ${JSON.stringify(sent)}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`${done.status}: ${sent.hash}`);
  return done;
}

const asset = new Asset("TUSD", issuer.publicKey());
await Promise.all(
  [sponsor, broker].map((who) => send(who, Operation.changeTrust({ asset }))),
);
await send(
  issuer,
  Operation.payment({ destination: sponsor.publicKey(), asset, amount: "1000000" }),
);
const token = asset.contractId(Networks.TESTNET);
await send(deployer, Operation.createStellarAssetContract({ asset }), true).catch((error) => {
  // The test dollar outlives redeploys of the contract.
  if (!String(error.message).includes("ExistingValue")) throw error;
});
console.log("test dollar", token);

const wasm = readFileSync("../target/wasm32v1-none/release/seabe.wasm");
await send(deployer, Operation.uploadContractWasm({ wasm }), true);
const wasmHash = hash(wasm);

const deployTx = await contract.Client.deploy(
  {
    config: {
      agent: agent.publicKey(),
      broker: broker.publicKey(),
      token,
      max_price_age: 60n * 24n * 60n * 60n,
    },
  },
  {
    wasmHash,
    networkPassphrase: Networks.TESTNET,
    rpcUrl: "https://soroban-testnet.stellar.org",
    publicKey: deployer.publicKey(),
    ...contract.basicNodeSigner(deployer, Networks.TESTNET),
  },
);
const deployed = await deployTx.signAndSend();
const contractId = deployed.result.options.contractId;
console.log("contract", contractId);

writeFileSync(
  "src/deployment.json",
  JSON.stringify(
    {
      network: "testnet",
      contractId,
      token,
      wasmHash: Buffer.from(wasmHash).toString("hex"),
      sponsor: sponsor.publicKey(),
      broker: broker.publicKey(),
      agent: agent.publicKey(),
      deployTx: deployed.sendTransactionResponse!.hash,
    },
    null,
    2,
  ) + "\n",
);
