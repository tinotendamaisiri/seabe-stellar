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
// Circle's own test dollar, which can arrive from other blockchains.
const usdc = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
await Promise.all(
  [sponsor, broker].map(async (who) => {
    await send(who, Operation.changeTrust({ asset }));
    await send(who, Operation.changeTrust({ asset: usdc }));
  }),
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

async function upload(name: string) {
  const wasm = readFileSync(`../target/wasm32v1-none/release/${name}.wasm`);
  await send(deployer, Operation.uploadContractWasm({ wasm }), true);
  return hash(wasm);
}
const inboxHash = await upload("inbox");
const wasmHash = await upload("seabe");

const deployTx = await contract.Client.deploy(
  {
    config: {
      agent: agent.publicKey(),
      broker: broker.publicKey(),
      tokens: [token, usdc.contractId(Networks.TESTNET)],
      inbox_wasm: inboxHash,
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
      usdc: usdc.contractId(Networks.TESTNET),
      wasmHash: Buffer.from(wasmHash).toString("hex"),
      inboxHash: Buffer.from(inboxHash).toString("hex"),
      sponsor: sponsor.publicKey(),
      broker: broker.publicKey(),
      agent: agent.publicKey(),
      deployTx: deployed.sendTransactionResponse!.hash,
    },
    null,
    2,
  ) + "\n",
);
