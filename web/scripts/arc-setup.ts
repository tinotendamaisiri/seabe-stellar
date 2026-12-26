/**
 * The sponsor's one step on Arc: allow the agent to move a fixed amount of
 * USDC and no more, and give the agent a little for fees. Run it again after
 * topping up the sponsor's wallet at https://faucet.circle.com
 */
export {};
process.loadEnvFile(".env.local");
const { agentAllowance, approve, arcWallet, toArc } = await import("../src/lib/bridge");
const { parseEther } = await import("viem");

const limit = Number(process.argv[2] ?? 100);
const [sponsor, agent] = [arcWallet("SPONSOR"), arcWallet("AGENT")];
console.log("sponsor", sponsor.account.address, "agent", agent.account.address);
console.log("approve", await approve("SPONSOR", agent.account.address, toArc(limit)));
console.log("fees", await sponsor.sendTransaction({ to: agent.account.address, value: parseEther("1") }));
console.log("the agent can move", await agentAllowance(), "dollars");
