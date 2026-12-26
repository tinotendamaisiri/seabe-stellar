/**
 * Everything on Arc, in one run after the sponsor's wallet has test USDC from
 * https://faucet.circle.com: gives the agent and the broker a little for fees,
 * lets the agent move a fixed amount and no more, and puts the desk at the
 * address the Stellar contract expects. Safe to run again.
 */
process.loadEnvFile(".env.local");
import { StrKey } from "@stellar/stellar-sdk";
import { type Hex, parseEther, toHex } from "viem";
import deployment from "../src/deployment.json";
import { abi, bytecode } from "../src/desk.json";
const { agentAllowance, approve, ARC_USDC, arcChain, arcTx, arcWallet, contractBytes, FORWARDER, toArc, TOKEN_MESSENGER } =
  await import("../src/lib/bridge");

/** Circle's contract that checks messages arriving on Arc. */
const TRANSMITTER = "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275";
const limit = Number(process.argv[2] ?? 100);
const [sponsor, agent, broker] = [arcWallet("SPONSOR"), arcWallet("AGENT"), arcWallet("BROKER")];

for (const { account } of [agent, broker]) {
  const balance = await arcChain.getBalance({ address: account.address });
  if (balance >= parseEther("0.5")) continue;
  const hash = await sponsor.sendTransaction({ to: account.address, value: parseEther("1") });
  await arcChain.waitForTransactionReceipt({ hash });
  console.log("fees for", account.address, arcTx(hash));
}

if (!(await arcChain.getCode({ address: deployment.desk as Hex }))) {
  const pot = toHex(StrKey.decodeContract(deployment.contractId));
  const args = [ARC_USDC, TRANSMITTER, TOKEN_MESSENGER, broker.account.address, pot, contractBytes(FORWARDER)];
  const hash = await broker.deployContract({ abi, bytecode: bytecode as Hex, args });
  const { contractAddress, status } = await arcChain.waitForTransactionReceipt({ hash });
  if (status !== "success" || contractAddress?.toLowerCase() !== deployment.desk.toLowerCase()) {
    throw new Error(`The desk is at ${contractAddress}, not ${deployment.desk}. Deploy Stellar again.`);
  }
  console.log("desk", contractAddress, arcTx(hash));
}

console.log("allowance", arcTx(await approve("SPONSOR", agent.account.address, toArc(limit))));
console.log("the agent can move", await agentAllowance(), "dollars");
