import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Abi, Hex } from "viem";

const solc = createRequire(import.meta.url)("solc") as { compile: (input: string) => string };

/** Compiles contracts/route/SeabeRoute.sol. */
export function compile(): { abi: Abi; bytecode: Hex } {
  const { contracts, errors = [] } = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources: { "SeabeRoute.sol": { content: readFileSync("../contracts/route/SeabeRoute.sol", "utf8") } },
        settings: {
          optimizer: { enabled: true, runs: 1000 },
          outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
        },
      }),
    ),
  );
  for (const { formattedMessage } of errors) console.log(formattedMessage);
  const { abi, evm } = contracts["SeabeRoute.sol"].SeabeRoute;
  return { abi, bytecode: `0x${evm.bytecode.object}` };
}
