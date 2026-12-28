import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Abi, Hex } from "viem";

const solc = createRequire(import.meta.url)("solc") as { compile: (input: string) => string };

/** Compiles one contract from contracts/route. */
export function compile(file = "SeabeRoute.sol", name = "SeabeRoute"): { abi: Abi; bytecode: Hex } {
  const { contracts, errors = [] } = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources: { [file]: { content: readFileSync(`../contracts/route/${file}`, "utf8") } },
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
