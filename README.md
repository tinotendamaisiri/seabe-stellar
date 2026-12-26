# Seabe

**One pot for a family in different countries. When someone pays a shop, they get a small share of the
company behind it.**

The family puts dollars in one pot on Stellar and sets a rule: "Match 2% of what we spend, up to $5 a
month." Mom buys lunch in Harare, Dad buys groceries in Toronto. For each purchase, an AI agent finds
out who owns the shop, moves the money to the blockchain where that share is sold, and buys that
person a small piece. A Stellar contract enforces the rule, so the agent can't overspend even if it is
fooled. The agent never picks winners: what you buy decides the company, and the family sets how the
pot is split.

"Seabe" is Setswana for a part or a contribution. Built for Stellar Hacks: Full Orbit.

> Everything runs on **test networks**. The dollars and shares are not real, and we play the part of
> both brokers.

## No list of shops

Nothing about shops is prepared. The agent searches the internet for each one, in any country and any
currency, and only then checks whether the company it found can be bought:

- **Yes:** it buys the share.
- **No:** it says why, and the money stays in the pot. The owner may be private, or listed only on a
  stock exchange that no blockchain reaches yet.
- **The market is closed:** it says when it opens, keeps the purchase, and buys once there is a price.
- **The shop is a franchise:** it says so, and offers the brand's owner instead, or to skip.
- **It can't prove who owns the shop:** it asks the family, and remembers the answer for them only.

What can be bought comes from the live list of real tokenized shares at xStocks (1,554 on December 25,
2026) and six companies on the Victoria Falls Stock Exchange in Harare. Those six, with their closing
prices from December 24, 2026, are the only companies written into the code.

## How it works

1. **Read.** The family types a shop, or pastes a payment message. Claude Haiku 5.5 reads the message,
   and the code checks that what it read really appears in the text.
2. **Investigate.** Claude Opus 5.6 searches the web for who owns the shop there today. A purchase
   needs one company and pages from two different websites that the search really returned.
3. **Buy.** For a share in Harare, the contract on Stellar buys it. For any other, the contract sends
   the dollars and the order together to Arc with Circle's CCTP. There a second contract, the desk,
   checks the price and buys the share, or sends the dollars back.
4. **Tell them.** They get a short note, and Mom's is in Shona too.

## Money between blockchains

The sponsor can keep their dollars in their own wallet on Arc. When a purchase needs money, the agent
brings over only the missing amount, and the purchase then carries on.

- Every pot has its own deposit address on Stellar, a tiny contract that only Seabe can empty.
- The agent spends from an allowance on Arc, so the sponsor caps it there as well.
- The Stellar contract writes the order into the transfer. The desk fills only orders from that
  contract, so nobody can change one on the way.

The desk is not on Arc's test network yet, and no transfer has been run there. Its tests pass on a
local blockchain with stand-ins for Circle's contracts.

## What is new here

Agent wallets with spending limits exist, and so do agents that trade shares. Seabe uses them for
something else: turning a family's everyday shopping into ownership, wherever each of them shops. The
hard part is the investigation, because the name over the door is often a franchise, and the owner is
often two companies away.

## Why Stellar

The money crosses borders, and parties who don't know each other share one pot: the family, the
brokers and the agent. Each has its own key and can do only its own job.

| The contract refuses when | Error |
| --- | --- |
| the pot is paused | `PlanPaused` |
| this payment was already counted | `ReceiptUsed` |
| the purchase is over the sponsor's limit | `PurchaseTooLarge` |
| a monthly limit is used up: the pot's, a market's part or a person's own | `CapReached` |
| the broker's price is too old | `StalePrice` |
| the broker doesn't hold enough shares | `NotBacked` |
| the price moved, so too few shares would be bought | `TooFewShares` |
| the buyer isn't in this family | `NotInFamily` |

Only the sponsor can change the rule or take the money back. Only a member can set their own lower
limit. The agent can invest within the rule or pause the pot, and nothing else. Payment messages stay
off the chain: only a keyed fingerprint of each payment is stored.

## On the test network

- Contract: [`CCFBGP6GB3HP2GW6H5HC5YOVUP73J7CJHYUGWXEX7ESH6VK7KVDSTKYZ`](https://stellar.expert/explorer/testnet/contract/CCFBGP6GB3HP2GW6H5HC5YOVUP73J7CJHYUGWXEX7ESH6VK7KVDSTKYZ)
- Test dollar: `CDQA6WCN4DXST2NNFGLGQ26GZOQ2MG4L2X3NPIXVCNXDSLRYN3GDIE5I`
- [Contract deployed](https://stellar.expert/explorer/testnet/tx/d13344656b0b5cb3de366e9d0b3e6e1b1f18e8dfec0c186e6dd4375783911c13)
- [A purchase](https://stellar.expert/explorer/testnet/tx/963a6afea9fa6faaf54da89e7ec45aafe4617dd132579c4113f2fe3a150aefde)
- [A sponsor taking the unspent money back](https://stellar.expert/explorer/testnet/tx/82dd1ada02a098146b1e3a49917a10891b8d1b1f5ef0544cc2e42d40b511cf91)

## Run it

You need Rust with the `wasm32v1-none` target, the Stellar CLI and Node 22.

```sh
stellar contract build      # first, because the tests load the built deposit contract
cargo test                  # 24 tests
(cd desk && npm install && npm test)   # 8 tests, on a local blockchain

cd web
npm install
npm run keys                # makes funded test accounts and writes .env.local
npm run deploy:testnet      # a test dollar and a fresh contract
npm run seed                # the broker's first report
npm run smoke               # one purchase and the refusals, on the test network
npm run arc                 # the desk on Arc, once the sponsor's wallet there has test USDC
npm run dev
```

The agent calls Claude through the Vercel AI Gateway. Set `AI_GATEWAY_API_KEY` in `web/.env.local`;
on Vercel the app signs in by itself. `npm run shops` tries the agent on shops around the world, and
costs real money to run.

## How well the agent does

On December 25, 2026 we gave it 12 shops in 11 countries that nothing in the code mentions. We judged
the answers ourselves, from the pages the agent cited.

| Shop | Owner it found | Outcome |
| --- | --- | --- |
| Apple Store, New York | Apple | can buy |
| Tesco Express, London | Tesco | on the list, waits for London to open |
| Zara, Madrid | Inditex | on the list, waits for Madrid to open |
| Tim Hortons, Toronto | a local franchise | offers the brand's owner |
| KFC, Shanghai | Yum China | can't buy it, offers the brand's owner |
| Woolworths, Sydney | Woolworths Group | not on any blockchain we reach |
| 7-Eleven, Tokyo | Seven & i | not on any blockchain we reach |
| Jollibee, Manila | Jollibee Foods | not on any blockchain we reach |
| Carrefour, Dubai | Majid Al Futtaim | private |
| Shoprite, Lagos | Ketron | private |
| Lidl, Berlin | Schwarz Group | private |
| Mama Nkechi Stores, Enugu | none | couldn't tell, so it asks |

## What this doesn't do yet

- A purchase that waits for a market is kept in the browser, so it is bought only while the app is open.
- The message formats are made up. They still need testing against real EcoCash messages.
- A person pastes the message. A real app would read it on the phone, with permission.
- The contract proves nobody is promised more shares than the broker reports. It can't prove the
  broker's report is true.
- The demo server holds the family's test keys so that visitors don't need a wallet.
- A real launch needs a licensed broker and approval from regulators.
- The Shona has not been checked by a native speaker.
- Most of the world's shops still end in "can't buy this one", because few companies outside America
  have tokenized shares.
- Our desk on Arc sells test shares at the real token's price. It doesn't trade the real tokens, which
  live on other blockchains.
