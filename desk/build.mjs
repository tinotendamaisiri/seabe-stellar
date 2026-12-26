/** Compiles the desk and saves what the app needs to deploy and call it. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import solc from "solc";

const files = readdirSync("contracts");
const output = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: "Solidity",
      sources: Object.fromEntries(
        files.map((f) => [f, { content: readFileSync(`contracts/${f}`, "utf8") }]),
      ),
      settings: {
        optimizer: { enabled: true, runs: 200 },
        evmVersion: "cancun",
        outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
      },
    }),
  ),
);
for (const e of output.errors ?? []) console.error(e.formattedMessage);
if (output.errors?.some((e) => e.severity === "error")) process.exit(1);

const artifact = (file, name) => {
  const { abi, evm } = output.contracts[file][name];
  return `${JSON.stringify({ abi, bytecode: `0x${evm.bytecode.object}` })}\n`;
};
mkdirSync("out", { recursive: true });
writeFileSync("out/FakeCircle.json", artifact("Fakes.sol", "FakeCircle"));
writeFileSync("../web/src/desk.json", artifact("Desk.sol", "Desk"));
