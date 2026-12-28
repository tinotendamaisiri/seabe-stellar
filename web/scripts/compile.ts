import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Abi, Hex } from "viem";

const solc = createRequire(import.meta.url)("solc") as { compile: (input: string) => string };

const FOLDER = "../contracts/route";
/** They import from each other, so the compiler gets all of them. */
const sources = Object.fromEntries(
  readdirSync(FOLDER).map((file) => [file, { content: readFileSync(`${FOLDER}/${file}`, "utf8") }]),
);

/** Compiles one contract from contracts/route. */
export function compile(file = "SeabeRoute.sol", name = "SeabeRoute"): { abi: Abi; bytecode: Hex } {
  const { contracts, errors = [] } = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources,
        settings: {
          optimizer: { enabled: true, runs: 1000 },
          outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
        },
      }),
    ),
  );
  for (const { formattedMessage } of errors) console.log(formattedMessage);
  const { abi, evm } = contracts[file][name];
  return { abi, bytecode: `0x${evm.bytecode.object}` };
}
