/** Puts a fresh Seabe on Stellar's test network and writes src/deployment.json. */
import { readFileSync, writeFileSync } from "node:fs";
import {
  Address,
  Asset,
  BASE_FEE,
  contract,
  hash,
  Keypair,
  nativeToScVal,
  Networks,
  Operation,
  rpc,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { STELLAR_USDC } from "../src/lib/chains";

process.loadEnvFile(".env.local");

const RPC_URL = "https://soroban-testnet.stellar.org";
/** The test broker takes no order under this many dollars. */
const MIN_ORDER = 5;
/** Less for the dollars from other chains, because people move cents in the test. */
const MIN_ABROAD = 0.25;
const MAX_PRICE_AGE = 60 * 60;
/** About a year and a half, close to the longest the network allows. */
const PERMISSION_LEDGERS = 3_000_000;
const PLENTY = "1000000";

const networkPassphrase = Networks.TESTNET;
const server = new rpc.Server(RPC_URL);
const key = (name: string) => Keypair.fromSecret(process.env[`${name}_SECRET`]!);
const [deployer, issuer, sponsor, broker, agent] = [
  "DEPLOYER",
  "ISSUER",
  "SPONSOR",
  "BROKER",
  "AGENT",
].map(key);

async function send(source: Keypair, operations: xdr.Operation[], isContractCall = false) {
  const builder = new TransactionBuilder(await server.getAccount(source.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase,
  }).setTimeout(60);
  for (const operation of operations) builder.addOperation(operation);
  const built = builder.build();
  const tx = isContractCall ? await server.prepareTransaction(built) : built;
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  if (sent.status !== "PENDING") throw new Error(`Not accepted: ${JSON.stringify(sent)}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`${done.status}: ${sent.hash}`);
}

const asset = new Asset("TUSD", issuer.publicKey());
const token = asset.contractId(networkPassphrase);
const isNewToken = await server.getContractInstance(token).then(
  () => false,
  () => true,
);
if (isNewToken) {
  await Promise.all([sponsor, broker].map((who) => send(who, [Operation.changeTrust({ asset })])));
  await send(
    issuer,
    [sponsor, broker].map((who) =>
      Operation.payment({ destination: who.publicKey(), asset, amount: PLENTY }),
    ),
  );
  await send(deployer, [Operation.createStellarAssetContract({ asset })], true);
  // A small market, so that a client whose wallet holds only lumens can tip in
  // dollars: Stellar swaps on the way.
  const market = { selling: asset, buying: Asset.native(), amount: "100000", price: "4" };
  await send(sponsor, [Operation.manageSellOffer(market)]);
}
console.log("test dollar", token);

async function deploy(name: string, args: Record<string, unknown>): Promise<string> {
  const wasm = readFileSync(`contracts/${name}.wasm`);
  await send(deployer, [Operation.uploadContractWasm({ wasm })], true);
  const tx = await contract.Client.deploy(args, {
    wasmHash: hash(wasm),
    networkPassphrase,
    rpcUrl: RPC_URL,
    publicKey: deployer.publicKey(),
    ...contract.basicNodeSigner(deployer, networkPassphrase),
  });
  const { contractId } = (await tx.signAndSend()).result.options;
  console.log(name, contractId);
  return contractId;
}

/** A Seabe that buys with one kind of dollar. The broker promises to buy shares back, so workers can sell at any time. */
async function deploySeabe(dollar: string, minOrder: number): Promise<string> {
  const config = {
    token: dollar,
    broker: broker.publicKey(),
    min_order: BigInt(minOrder * 10_000_000),
    max_price_age: BigInt(MAX_PRICE_AGE),
  };
  const contractId = await deploy("seabe", { config });
  const { sequence } = await server.getLatestLedger();
  const approval = Operation.invokeContractFunction({
    contract: dollar,
    function: "approve",
    args: [
      new Address(broker.publicKey()).toScVal(),
      new Address(contractId).toScVal(),
      nativeToScVal(BigInt(PLENTY) * 10_000_000n, { type: "i128" }),
      nativeToScVal(sequence + PERMISSION_LEDGERS, { type: "u32" }),
    ],
  });
  await send(broker, [approval], true);
  return contractId;
}

const seabe = await deploySeabe(token, MIN_ORDER);
// The second one buys with Circle's dollars, which is what arrives from other chains.
await send(broker, [Operation.changeTrust({ asset: new Asset("USDC", STELLAR_USDC.issuer) })]);
const abroad = await deploySeabe(STELLAR_USDC.contract, MIN_ABROAD);
const locker = await deploy("locker", { keeper: agent.publicKey() });

const file = "src/deployment.json";
const deployment = {
  // The dock for LayerZero and Axelar stays: scripts/dock.ts puts up a new one.
  ...JSON.parse(readFileSync(file, "utf8")),
  ...{ network: "testnet", seabe, abroad, locker, token },
  usdc: STELLAR_USDC.contract,
  issuer: issuer.publicKey(),
  broker: broker.publicKey(),
};
writeFileSync(file, `${JSON.stringify(deployment, null, 2)}\n`);
