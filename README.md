# Seabe

**Own a piece of what you can't put down.**

TikTok, WhatsApp and ChatGPT earn from every minute and token people give them. Seabe turns that same
use into shares in the companies behind them, for a whole family, from one pot on Stellar.

A family puts dollars in a pot and sets its own rates, such as "30 cents for an hour in an app, a cent
for every thousand AI tokens, never more than $10 a month". Every phone, computer and browser reports
to one place. At the end of the day Seabe adds them up, and the next morning an agent buys the shares.
A Stellar contract enforces the limits, so the agent can't overspend even if it is fooled.

"Seabe" is Setswana for a part or a contribution. Built for Stellar Hacks: Full Orbit.

**Try it:** https://seabe-psi.vercel.app

> Everything runs on **test networks**. The dollars and shares are not real, and we play the part of
> the broker.

## One day, from every device

| Source | Minutes | AI tokens |
| --- | --- | --- |
| [Helper for computers](web/meter) | Mac apps, and an iPhone's apps through Apple's Share Across Devices | Exact, from the logs that coding tools such as Claude Code keep |
| [Browser add-on](browser) | Any website | Chats on any AI site you allow, and your Claude and ChatGPT accounts |
| [Android app](android) | Every app, and websites | AI apps on the screen, and your Claude and ChatGPT accounts |
| [iPhone app](ios) | Every app and website, by the hour, from Screen Time | Your Claude and ChatGPT accounts |
| Claude connector | | The chat you ask it to count, as Claude's own estimate |

**The same minute counts once.** Instagram on a phone and instagram.com on a laptop lead to the same
company, so the contract joins their minutes. **The same chat counts once,** even when the account, the
browser and the phone all saw it. [How a day is added up](docs/reporting.md#how-a-day-is-added-up)

**There is no list of apps.** Any app or site works. The first time anyone uses one, an agent looks up
the company behind it on the web and saves the answer in the contract, so the next family doesn't wait
for a search. If a company can't be bought, Seabe says why and the money stays in the pot.

## Reports go one way

Any device or service can report to Seabe, and none can look inside. Each gets a key of its own that a
family member can switch off. The key can report use for that one person, and what comes back is a
receipt: never the pot, the amounts, the shares or the family. Pages, searches and chats never leave
the device. [The reporting interface](docs/reporting.md)

## Why Stellar

**Paying by the token.** A computer that uses AI tools holds a
[one-way payment channel](https://github.com/stellar-experimental/one-way-channel) with a few dollars
in it. As tokens are used, it signs a new total every few seconds, which costs nothing. The pot
collects the last total in one transaction. The channel can pay only this family's pot, and never more
than was signed.

**One pot, several countries.** The sponsor can keep their dollars in their own wallet on Arc. When a
share is earned, the agent brings over only what is missing with Circle's CCTP. The Stellar contract
then sends the dollars out with the order written into the transfer. A second contract on Arc, the
desk, fills only orders from ours, or sends the dollars back.

**Rules the agent can't bend.** The contract refuses when:

| | Error |
| --- | --- |
| the pot is paused | `PlanPaused` |
| these minutes or tokens were already paid for | `AlreadyCounted` |
| the app was used past the family's daily maximum | `DailyMaxReached` |
| a monthly limit is used up, the pot's or a person's own | `CapReached` |
| the broker's price is too old | `StalePrice` |
| the broker doesn't hold enough shares | `NotBacked` |
| the price moved, so too few shares would be bought | `TooFewShares` |
| the buyer isn't in this family | `NotInFamily` |

Only the sponsor can change the rates or take the money back. Only a member can set their own lower
limit. The agent never picks winners: what you use decides the company. App names stay off the chain,
where the contract keeps only fingerprints, numbers and locked notes.

## On the test network

- Contract: [`CAQURRFW72QWHSKQCVXNBYDCP4CYGG3MT6ZADF5DDWBODUNAS2WROP3W`](https://stellar.expert/explorer/testnet/contract/CAQURRFW72QWHSKQCVXNBYDCP4CYGG3MT6ZADF5DDWBODUNAS2WROP3W)
- Desk on Arc: [`0x03e8CeBB710DC072FdF5AB466d8e481c76840D34`](https://explorer.testnet.arc.io/address/0x03e8CeBB710DC072FdF5AB466d8e481c76840D34)
- [A family's pot being made](https://stellar.expert/explorer/testnet/tx/8e4d440e3b918944549bf111ed931983063f01121f9f24bacc4c3c588daf97eb)

## Run it

You need Rust with the `wasm32v1-none` target, the Stellar CLI and Node 22.

```sh
stellar contract build      # first, because the tests load the built deposit contract
cargo test                  # 31 tests
(cd desk && npm install && npm test)   # 8 tests, on a local blockchain

cd web
npm install
npm run keys                # makes funded test accounts and writes .env.local
npm run deploy:testnet      # a test dollar and a fresh contract
npm run arc                 # the desk on Arc, once the sponsor's wallet there has test USDC
npm run smoke               # one day of use and the refusals, on the test network
npm run dev
npm run report              # six devices report one person's day; checks every total
```

`npm run report https://seabe-psi.vercel.app` runs the same check against the live app.

The agent calls Claude Haiku 5.5 through the Vercel AI Gateway. Set `AI_GATEWAY_API_KEY` in
`web/.env.local`; on Vercel the app signs in by itself.

The iPhone app needs Xcode 26.4 or later and a paid Apple developer account: open
`ios/Seabe.xcodeproj`, choose your team and run it on an iPhone.

`scripts/pack.sh` builds the three downloads: the helper, the add-on and the Android app. It needs
Gradle and the Android SDK. `channel/channel.wasm` is a build of Stellar's own payment channel, under
its Apache 2.0 license. The helper counts with [ccusage](https://github.com/ccusage/ccusage).

## What this doesn't do yet

- Claude and ChatGPT have no official way to read a person's own token count. We estimate it from the
  chats in the account, on the person's device, through addresses that can change without notice.
- A share whose market is closed is bought the next time someone's device or app closes the day.
- The iPhone app has to be installed from Xcode. Apple lets a developer read app names from Screen
  Time on their own devices anywhere, but for customers only in the EU, and only after it approves the
  app. Everyone else needs a Mac, which can read the iPhone's time.
- Someone who uses both the iPhone app and the helper on a Mac should switch one off for the iPhone,
  because Screen Time gives the app hours and the Mac minutes, and the two don't line up.
- The desk on Arc sells test shares at the live price of the real tokenized share. It doesn't trade
  the real ones, which live on other blockchains.
- The contract proves nobody is promised more shares than the broker reports. It can't prove the
  broker's report is true.
- The demo server holds the family's test keys so that visitors don't need a wallet.
- A real launch needs a licensed broker and approval from regulators.
