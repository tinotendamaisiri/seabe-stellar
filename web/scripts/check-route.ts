/** Runs SeabeRoute against the real contracts of Circle, LayerZero and Axelar in a simulated block. Nothing is sent and nothing is spent. */
import assert from "node:assert/strict";
import { StrKey, Keypair } from "@stellar/stellar-sdk";
import { type Abi, decodeErrorResult, encodeAbiParameters, encodeDeployData, encodeFunctionData, erc20Abi, getContractAddress, type Hex, keccak256, parseAbi, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { AXELAR, CHAINS, FORWARDER, LAYERZERO, MESSENGER } from "../src/lib/chains";
import deployment from "../src/deployment.json";
import { reader } from "../src/lib/evm";
import { compile } from "./compile";
import { ethereumKey, signAllowance, signMove, signRules, toUnits } from "../src/lib/terms";

const PERMIT = parseAbi(["function permit(address,address,uint256,uint256,uint8,bytes32,bytes32)"]);
const id = "sepolia";
const { usdc, chainId } = CHAINS[id];
const { abi, bytecode } = compile();
const [layerzero, axelar] = ["LayerZeroLane", "AxelarLane"].map((name) => compile("Lanes.sol", name));
const client = reader(id);

const relay = privateKeyToAccount(generatePrivateKey()).address;
const agent = privateKeyToAccount(generatePrivateKey());
const stellar = Keypair.random();
const worker = ethereumKey(stellar);
const [route, ...lanes] = [2n, 0n, 1n].map((nonce) => getContractAddress({ from: relay, nonce }));
const place = { chainId, route };
const decision = keccak256("0x01");
const [second, third, fourth] = (["0x02", "0x03", "0x04"] as const).map((one) => keccak256(one));
const dock = toHex(StrKey.decodeContract(deployment.dock));

const rules = { worker: worker.address, agent: agent.address, dailyMax: toUnits(0.5), account: stellar.publicKey(), version: 1 };
const signed = await signRules(worker, place, rules);
const permit = await signAllowance(worker, place, usdc, { value: toUnits(100), deadline: 2n ** 40n, nonce: 0n });
const call = (functionName: string, args: unknown[], to: Hex = route, using: Abi = abi) => ({ from: relay, to, data: encodeFunctionData({ abi: using, functionName, args }) });
const move = async (dollars: number, what: Hex, way = 0, by = agent) => {
  const amount = toUnits(dollars);
  return call("move", [worker.address, amount, what, way, await signMove(by, place, { worker: worker.address, amount, decision: what, way })]);
};

const { gateway, gasService } = AXELAR.ethereum;
/** Each call, and what has to come of it. */
const steps: [string, { from: Hex; to?: Hex; data: Hex }][] = [
  ["ok", { from: relay, data: encodeDeployData({ ...layerzero, args: [usdc, LAYERZERO.ethereum.endpoint, dock] }) }],
  ["ok", { from: relay, data: encodeDeployData({ ...axelar, args: [usdc, gateway, gasService, AXELAR.stellar.name, deployment.dock] }) }],
  ["ok", { from: relay, data: encodeDeployData({ abi, bytecode, args: [usdc, [MESSENGER, ...lanes], toHex(StrKey.decodeContract(FORWARDER))] }) }],
  ["ok", call("open", [route], lanes[0], layerzero.abi)],
  ["ok", call("open", [route], lanes[1], axelar.abi)],
  ["RouteIsSet", call("open", [relay], lanes[1], axelar.abi)],
  ["NoRules", await move(0.3, decision)],
  ["WrongSignature", call("setRules", [worker.address, agent.address, toUnits(9), rules.account, signed])],
  ["ok", call("setRules", [worker.address, agent.address, rules.dailyMax, rules.account, signed])],
  ["WrongSignature", call("setRules", [worker.address, agent.address, rules.dailyMax, rules.account, signed])],
  ["ok", call("permit", [worker.address, route, permit.value, permit.deadline, permit.v, permit.r, permit.s], usdc, PERMIT)],
  ["OverLimit 750000,500000", await move(0.75, decision)],
  ["WrongSignature", await move(0.2, decision, 0, worker)],
  ["NoSuchWay 3", await move(0.2, decision, 3)],
  ["ok", await move(0.2, decision)],
  ["AlreadyMoved", await move(0.1, decision, 1)],
  // One limit holds for all three ways together.
  ["ok", await move(0.2, second, 1)],
  ["OverLimit 200000,100000", await move(0.2, third, 2)],
  ["OverLimit 200000,100000", await move(0.2, third)],
  ["ok", await move(0.1, third, 2)],
  ["OverLimit 10000,0", await move(0.01, fourth, 1)],
  ["ok", call("collect", [relay, toUnits(0.2)], lanes[0], layerzero.abi)],
  ["ok", call("balanceOf", [worker.address], usdc, erc20Abi)],
];

// Circle keeps balances in the tenth slot of its dollar contract.
const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [worker.address, 9n]));
const [block] = (await client.request({
  method: "eth_simulateV1" as never,
  params: [
    {
      blockStateCalls: [
        {
          stateOverrides: {
            ...Object.fromEntries([relay, ...lanes].map((one) => [one, { balance: toHex(10n ** 20n) }])),
            [usdc]: { stateDiff: { [slot]: toHex(toUnits(2), { size: 32 }) } },
          },
          calls: steps.map(([, one]) => one),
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
    const { errorName, args = [] } = decodeErrorResult({ abi: [...abi, ...layerzero.abi], data });
    return [errorName, args.join()].filter(Boolean).join(" ");
  } catch {
    return `${error?.message} ${data}`;
  }
});
console.log(got.map((g, i) => `${g} (${Number(block.calls[i].gasUsed)} gas)`).join("\n"));
assert.deepEqual(got, steps.map(([wanted]) => wanted));
assert.equal(BigInt(block.calls.at(-1)!.returnData), toUnits(1.5));
console.log("All as it should be.");
