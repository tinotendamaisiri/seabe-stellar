/** Runs SeabeRoute against Circle's real contracts in a simulated block. Nothing is sent and nothing is spent. */
import assert from "node:assert/strict";
import { StrKey, Keypair } from "@stellar/stellar-sdk";
import { type Abi, decodeErrorResult, encodeAbiParameters, encodeDeployData, encodeFunctionData, erc20Abi, getContractAddress, type Hex, keccak256, parseAbi, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { CHAINS, type ChainId, FORWARDER, MESSENGER } from "../src/lib/chains";
import { reader } from "../src/lib/evm";
import { compile } from "./compile";
import { ethereumKey, signAllowance, signMove, signRules, toUnits } from "../src/lib/terms";

const PERMIT = parseAbi(["function permit(address,address,uint256,uint256,uint8,bytes32,bytes32)"]);
const id = (process.argv[2] ?? "sepolia") as ChainId;
const { usdc, chainId } = CHAINS[id];
const { abi, bytecode } = compile();
const client = reader(id);

const relay = privateKeyToAccount(generatePrivateKey()).address;
const agent = privateKeyToAccount(generatePrivateKey());
const stellar = Keypair.random();
const worker = ethereumKey(stellar);
const route = getContractAddress({ from: relay, nonce: 0n });
const place = { chainId, route };
const decision = keccak256("0x01");
const later = keccak256("0x02");

const rules = { worker: worker.address, agent: agent.address, dailyMax: toUnits(0.5), account: stellar.publicKey(), version: 1 };
const signed = await signRules(worker, place, rules);
const permit = await signAllowance(worker, place, usdc, { value: toUnits(100), deadline: 2n ** 40n });
const call = (functionName: string, args: unknown[], to: Hex = route, using: Abi = abi) => ({ from: relay, to, data: encodeFunctionData({ abi: using, functionName, args }) });
const move = async (dollars: number, what: Hex, by = agent) => {
  const amount = toUnits(dollars);
  return call("move", [worker.address, amount, what, await signMove(by, place, { worker: worker.address, amount, decision: what })]);
};

const calls = [
  { from: relay, data: encodeDeployData({ abi, bytecode, args: [usdc, MESSENGER, toHex(StrKey.decodeContract(FORWARDER))] }) },
  await move(0.3, decision),
  call("setRules", [worker.address, agent.address, toUnits(9), rules.account, signed]),
  call("setRules", [worker.address, agent.address, rules.dailyMax, rules.account, signed]),
  call("setRules", [worker.address, agent.address, rules.dailyMax, rules.account, signed]),
  call("permit", [worker.address, route, permit.value, permit.deadline, permit.v, permit.r, permit.s], usdc, PERMIT),
  await move(0.75, decision),
  await move(0.3, decision, worker),
  await move(0.3, decision),
  await move(0.1, decision),
  await move(0.3, later),
  call("balanceOf", [worker.address], usdc, erc20Abi),
];
const wanted = ["ok", "NoRules", "WrongSignature", "ok", "WrongSignature", "ok", "OverLimit 750000,500000", "WrongSignature", "ok", "AlreadyMoved", "OverLimit 300000,200000", "ok"];

// Circle keeps balances in the tenth slot of its dollar contract.
const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [worker.address, 9n]));
const [block] = (await client.request({
  method: "eth_simulateV1" as never,
  params: [
    {
      blockStateCalls: [
        {
          stateOverrides: {
            [relay]: { balance: toHex(10n ** 20n) },
            [usdc]: { stateDiff: { [slot]: toHex(toUnits(2), { size: 32 }) } },
          },
          calls,
        },
      ],
    },
    "latest",
  ] as never,
})) as { calls: { status: Hex; returnData: Hex; gasUsed: Hex; error?: { data?: Hex; message: string } }[] }[];

const got = block.calls.map(({ status, returnData, error }) => {
  if (status === "0x1") return "ok";
  const data = error?.data ?? returnData;
  try {
    const { errorName, args = [] } = decodeErrorResult({ abi, data });
    return [errorName, args.join()].filter(Boolean).join(" ");
  } catch {
    return `${error?.message} ${data}`;
  }
});
console.log(got.map((g, i) => `${g} (${Number(block.calls[i].gasUsed)} gas)`).join("\n"));
assert.deepEqual(got, wanted);
assert.equal(BigInt(block.calls.at(-1)!.returnData), toUnits(1.7));
console.log("All as it should be.");
