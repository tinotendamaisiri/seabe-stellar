# Seabe

**When Mom pays a shop, her family abroad buys her a small share of the company that owns it.**

Someone in New York sets a rule: "Match 2% of what Mom spends, up to $5 a month." Mom pays at a shop
in Harare with mobile money and gets a text message, as she does today. An AI agent reads the
message, finds out which listed company owns the shop, and buys Mom a small share of it. A Stellar
contract holds the money and enforces the rule, so the agent can't overspend even if it is fooled.

"Seabe" is Setswana for a part or a contribution. Built for Stellar Hacks: Full Orbit.

> Everything runs on Stellar's **test network**. The dollars and shares are not real, and we play the
> part of the broker. Company names and prices are real closing prices from the Victoria Falls Stock
> Exchange on December 24, 2026.

## How it works

1. **Read.** Claude Haiku 5.5 pulls the shop, amount and transaction code from the message. The code
   then checks that all three really appear in the text.
2. **Investigate.** Claude Opus 5.6 searches the web for who owns the shop in Zimbabwe today. The app
   accepts "sure" only with a company the broker sells and pages from two different websites that the
   search really returned.
3. **Ask when unsure.** The app asks "Which company is this?" and remembers the answer, for that
   family only.
4. **Buy.** The agent calls the contract, which checks every limit itself.
5. **Tell Mom.** She gets a short note in Shona and English.

## Paying from another blockchain

The sponsor can keep their dollars in their own wallet on Arc. When a purchase needs money, the agent
moves only the missing amount to Mom's plan with Circle's CCTP, and the purchase then carries on.

- Every plan has its own deposit address on Stellar, a tiny contract that only Seabe can empty.
- The agent spends from an allowance on Arc, so the sponsor caps it there as well.
- Mom can set a monthly limit below the sponsor's. She signs that herself, and 0 stops everything.

This path is built but has not been run with real test dollars yet.

## What is new here

Agent wallets with spending limits exist. Seabe uses one for something else: turning a parent's
everyday shopping into ownership, paid for by family abroad. The hard part is the agent's
investigation, because payment messages show messy shop names, and the owner is often two companies
away.

## Why Stellar

The money crosses a border, and three parties who don't know each other share one plan: the sponsor
abroad, the broker, and the agent. Each has its own key and can do only its own job.

| The contract refuses when | Error |
| --- | --- |
| the plan is paused | `PlanPaused` |
| this payment was already counted | `ReceiptUsed` |
| the purchase is over the sponsor's limit | `PurchaseTooLarge` |
| the monthly limit, the sponsor's or Mom's, is used up | `CapReached` |
| the broker's price is too old | `StalePrice` |
| the broker doesn't hold enough shares | `NotBacked` |
| the price moved, so too few shares would be bought | `TooFewShares` |

Only the sponsor can change the rule or take the money back. Only Mom can set her own limit. The agent can invest within the rule or
pause the plan, and nothing else. Payment messages stay off the chain: only a keyed fingerprint of
the transaction code is stored.

## On the test network

- Contract: [`CC3TR44MFV6R5E7HPGGYO5EI6MBERNJ7RKDFR7E4Q4MOL523XHKGI4VS`](https://stellar.expert/explorer/testnet/contract/CC3TR44MFV6R5E7HPGGYO5EI6MBERNJ7RKDFR7E4Q4MOL523XHKGI4VS)
- Test dollar: `CDQA6WCN4DXST2NNFGLGQ26GZOQ2MG4L2X3NPIXVCNXDSLRYN3GDIE5I`
- [Contract deployed](https://stellar.expert/explorer/testnet/tx/f9ad51880bb4dee4c8c26daa5189c81ac3095282a35ad14c6a92e0716259051c)
- [A purchase](https://stellar.expert/explorer/testnet/tx/f31094bb25476876ce72649a4228cacf780299e79d06271b91e10cd7af0b92ca)
- [A sponsor taking the unspent money back](https://stellar.expert/explorer/testnet/tx/4814fdc9e4dafe85a9efbcd053776f4ac579d48099cbd3017a966248c9dd183c)

## Run it

You need Rust with the `wasm32v1-none` target, the Stellar CLI and Node 22.

```sh
stellar contract build      # first, because the tests load the built deposit contract
cargo test                  # 18 tests

cd web
npm install
npm run keys                # makes funded test accounts and writes .env.local
npm run deploy:testnet      # a test dollar and a fresh contract
npm run seed                # the broker's first report
npm run smoke               # one purchase and the refusals, on the test network
npm run arc                 # optional: lets the agent spend from the Arc wallet
npm run dev
```

The agent calls Claude through the Vercel AI Gateway. Set `AI_GATEWAY_API_KEY` in `web/.env.local`;
on Vercel the app signs in by itself. `npm run eval` scores the agent, and costs real money to run.

## How well the agent does

`web/scripts/eval.ts` has 32 made-up messages with answers written before the first run. On that run,
29 matched, and the agent never chose a wrong company to buy. The other 3:

- **National Foods:** we expected Innscor, but the agent found that Innscor owns only about 37%, so it
  declined. The agent was right, and we corrected the expected answer.
- **Colcom** and **Bakers Inn:** the agent asked the family when it could have bought.

## What this doesn't do yet

- The message formats are made up. They still need testing against real EcoCash messages.
- A person pastes the message. A real app would read it on the phone, with permission.
- The contract proves nobody is promised more shares than the broker reports. It can't prove the
  broker's report is true.
- The demo server holds the sponsor's and Mom's test keys so that visitors don't need a wallet.
- A real launch needs a licensed broker and approval from regulators.
- The Shona has not been checked by a native speaker.
- The Pulse page uses sample data.
