# Seabe

**Small tips. Shared investments. All over the world.** Your Seabe agent joins your tips with
others and invests them.

Petrol attendants, waiters, barbers and market vendors live on tips of a dollar or two. That is too
little for any broker, so the money never grows. With Seabe:

1. **Tips go straight to the worker**, into their own Stellar account. No agent is involved.
2. **When the day ends, the workers' agents meet.** Each agent works for one person and knows what
   that person needs, fears and refuses. It looks up companies, brainstorms with the other agents, and
   changes its mind only for a reason that is good for its own person.
3. **They pool the small tips and buy one share together.** Everyone owns exactly the part their
   own money bought and can sell it alone. An agent can always keep its person's money out.

The people at a table can share a counter, a street or a city, or live in different countries. Each
worker decides how far their agent may go to meet others.

*Seabe* is Setswana for a part, or a contribution.

**Try it:** https://seabe-psi.vercel.app. Create your tipping account: what you do, where you work
and what you're investing for. You get a code and a link for your clients. They open it and pay with
Apple Pay, or by card, with no account or app. A countdown runs to the end of your shift. Tip yourself, then
wait for it or press "Clock out now". You watch the agents meet, and your
tips go into the share most people want that day. Press your balance to see the tips behind it, by job. "Proof on Stellar" under each
investment opens the purchase in a public explorer.

When someone clocks out, their agent meets the others whose tips are waiting: first those in their
own group, then people of other groups, starting with whoever clocked out last. We keep some of the
accounts we opened ourselves tipped, so that there is company. The whole talk stays in each
account under "What the agents said", with its fingerprint on Stellar.

Where too few accounts have tips waiting, sample groups take the other seats. One agent speaks for
each group. Their head counts are made up, and so is the number of people in the line under the countdown.

## How to run

You need Node 22 and an API key for the agents' AI, from [Anthropic](https://platform.claude.com) or
the [Vercel AI Gateway](https://vercel.com/ai-gateway). An evening with five people costs a few
cents. Rust isn't needed: the built contracts are in the repository.

```sh
cd web
npm install
echo "ANTHROPIC_API_KEY=your key" >> .env.local     # or AI_GATEWAY_API_KEY
npm run demo
```

The first run makes and funds its own test accounts, puts its own copy of the contracts on Stellar's
test network, and opens the app on http://localhost:3000.

| Command, in `web/` | What it does |
| --- | --- |
| `npm run evening -- "a night market in Penang"` | Lives through a whole day against the running app, in any place you name, and checks every amount on Stellar itself |
| `npm test` | Tests who sits with whom, how the votes are counted, and how prices and clocks are read |
| `npx tsx scripts/many.ts` | Opens, funds and runs many accounts at once. The file says how |
| `npm run deploy` | Puts fresh contracts on the test network |
| `cargo test`, in the main folder | Tests the contracts (needs Rust) |

Optional settings: `STRIPE_TEST_KEY`, a secret test key from [Stripe](https://stripe.com), lets
clients pay on Stripe's test page, with Apple Pay or a card. `SEABE_MODEL` picks another model. `SEABE_PROVIDER` keeps the
gateway to one provider. `CRON_SECRET` lets the clock in
`web/vercel.json` end the day on every street each evening, without anyone pressing the button.

## On Stellar's test network

| | |
| --- | --- |
| Seabe contract | [`CC5YO7TWPJ3UHFFQZUJCYWLGTVCDHJZTVKBNXRVNTHK3GS7LPMHB42I5`](https://stellar.expert/explorer/testnet/contract/CC5YO7TWPJ3UHFFQZUJCYWLGTVCDHJZTVKBNXRVNTHK3GS7LPMHB42I5) |
| Locker contract | [`CALAKTZRY5LOU4RD6V775KBDTFMMUHIF5AQM4S7L4BVLBJVUPJ5BGTG5`](https://stellar.expert/explorer/testnet/contract/CALAKTZRY5LOU4RD6V775KBDTFMMUHIF5AQM4S7L4BVLBJVUPJ5BGTG5) |
| Four bartenders in Accra bought $8.38 of short US government bonds | [`7a916a2e…`](https://stellar.expert/explorer/testnet/tx/7a916a2e80f970035978fa723e455ffefbd73577efe5ee1c4b78ad53bf4f10af) |
| A barber in Lagos and hotel cleaners in Reykjavik bought $5.00 of Coca-Cola | [`a7826d79…`](https://stellar.expert/explorer/testnet/tx/a7826d79057f0fd57e321656c711a5b35d6ff163bb78a59db42fce384969b171) |
| Workers in Mexico City bought $5.77 of an S&P 500 fund, while two agents stayed out | [`edea6be1…`](https://stellar.expert/explorer/testnet/tx/edea6be1819a04884cb044d802a6ee091321bcf6276d8b505b80a76ba35b3010) |

The contracts on the other chains are in [`route.json`](web/src/route.json), and the ones on Stellar in
[`deployment.json`](web/src/deployment.json).

## Why it needs Stellar

An agent that can spend your money is only safe if something other than the agent holds the line.
Here that is the contract, in [`contracts/seabe`](contracts/seabe/src/lib.rs):

- **The worker signs the limits.** Most dollars a day, and how much must always stay. The key
  comes from a passkey on the worker's own device, so a face or a fingerprint logs them in, and we
  never see it. The device also checks what it is asked to sign.
- `web/src/lib/handover.ts` opens an account on a second device. A code from the first device works once,
  for five minutes, and our server only passes on a key that it can't unlock.
- **Every agent signs the whole deal.** One transaction carries the signatures of all agents that
  are in. If one is missing, or one person's limits don't allow it, nobody's money moves.
- **There is no pot to run off with.** The dollars go from each worker to the broker in the same
  step that writes down who owns what. Seabe's contract never holds them.
- **People set the rules first.** Nobody opens an account without choosing how much of their tips
  to invest, the most in a day, what to buy and what never to own. The contract holds the two about
  money. The server holds the half of the tips, a named company's vote and a banned company, whatever
  the AI writes. Banned kinds of business, such as tobacco, are for the agent to judge. The verdict
  shows each rule next to what happened. See [`rules.ts`](web/src/lib/rules.ts).
- **Only the worker can send money out.** "Send my money out" pays any wallet on Stellar that takes USDC.
  The worker signs the amount and the wallet on their own device, wherever the money is:
  [`SeabeSend.sol`](contracts/route/SeabeSend.sol) takes it from Ethereum or Arc, and one Stellar transaction
  the rest. We only hand it in and pay the network. It goes to a wallet, not to a bank. See
  [`leaving.ts`](web/src/lib/leaving.ts).
- **Agents can't do anything else.** They can't send money, sell, or raise a limit.
- **The talk can't be rewritten.** The purchase carries the fingerprint of the meeting's minutes, and
  the page works it out again in your browser.

Tips are ordinary Stellar payments in a test dollar, so any wallet can send one. Agents read the tips
from Stellar's own record, so there is no database that could disagree with it. Notes and messages
are kept encrypted in a second small contract, [`contracts/locker`](contracts/locker/src/lib.rs).

## Money from other chains

A card company pays out on whichever chain it uses. So a tip of a dollar or more lands in the worker's
own account on Ethereum, or on Arc, and the worker sees one balance. The agents decide first, and
only then do the dollars move to the worker's own account on Stellar, where they join the purchase.

**The agent picks the way.** Right before each move it gets the facts of that moment: what Circle takes
([`ways.ts`](web/src/lib/ways.ts) asks Circle), what the message costs in LayerZero's and Axelar's
contracts, how long the latest journeys took, and whether Seabe's dock holds enough. It picks one and
gives its reason. The worker is never asked about it and never sees it. Anyone can read it in the proof.
If the AI doesn't answer, the code takes the cheapest way that is in time, and the reason says so.

| Way | How the dollars cross |
| --- | --- |
| CCTP, from Ethereum and Arc | Circle burns them on one side and makes them again on the other |
| LayerZero and Axelar, from Ethereum | A [lane](contracts/route/Lanes.sol) locks them and sends a message. Seabe's [dock](contracts/dock/src/lib.rs) on Stellar pays the same amount out of dollars we put there. On these two ways the worker relies on Seabe until the dollars arrive |

**Fees are on record.** Each investment shows what the worker paid and what Seabe paid. The worker pays only
what Circle takes on the way, about 0.01%. Seabe pays the networks and the message, and our stand-in broker
asks nothing. Network costs are those of the test networks, counted at the price of ETH and XLM that day, so
they would differ on the real ones.

The worker's rules hold on that side as well. [`SeabeRoute.sol`](contracts/route/SeabeRoute.sol)
keeps what the worker signed: which agent may ask, the most it may move in a day, and the one Stellar
account the money can go to. One limit holds for all ways from a chain together, so an agent can't go
over it by changing ways. The agent signs each move and its way, a decision can move money only once,
and a move over the limit is refused on the public record. `npx tsx scripts/check-route.ts` tries all
of this against the real contracts of Circle, LayerZero and Axelar without sending anything. Ethereum
and Arc can't see each other, so the server holds the limit for both together.

Everyone with an account sees **What people invest in**, also before their first tip. "See all, with
proof" lists every move with its transactions, and counts them from the contracts themselves. Moves from
before December 28 went over a way that we had set. They stand apart from those where the agent picked.

To test this with many people, we made 500 accounts with [`many.ts`](web/scripts/many.ts), through
the same sign-up a person uses, and gave them a few cents of test money each. Their names, jobs,
cities, goals and rules are made up. What their agents decided is not: over a few evenings 475 of the 500
moved their money, and the rest kept it out or had too few others to buy with. For one group we set a minimum
of $0.75 each, to see what happens to a person whose limit is $0.50: the agent stayed out, and when it
asked all the same, [the contract refused](https://sepolia.etherscan.io/tx/0xab25417c1cce11653a4c477b98a8e603313be81476d8961099b3a24a4a6feebf).

## How the meeting works

Nothing in the talk is scripted. The code only decides who may speak, and the contract decides what
may be spent. See [`meeting.ts`](web/src/lib/meeting.ts) and [`agent.ts`](web/src/lib/agent.ts).

1. **Homework.** Every agent first writes down what it must do for its person, without anything
   personal. At the table that note is all it has, so it can't let private words slip. Then it
   prepares alone: what the broker sells, how a share did over the years, and the news. Nobody
   hears the others yet, so that the first voice doesn't set the tone for all.
2. **Brainstorm.** Everyone answers what the others said, all at the same moment, up to twice. It ends
   when all agree, when nobody moves, or after 30 seconds.
3. **Decision.** All decide at the same moment, without seeing each other's answer. The share most
   people want wins, if the pool reaches the broker's smallest order of $5, and everyone who is in
   puts their money into it. One that can't be reached in time is held to what it said last. An agent that speaks for a group counts for everyone in it. Nobody is
   asked again: the limits a worker signed are their yes. An agent can still keep its person's
   money out, or out of a share that person refuses to own.
4. **Purchase**, signed by each agent that is in.
5. **Report.** Each agent writes to its own person, in that person's language, and keeps a note for
   the next evening. The code writes the first line of every letter, with what happened to the
   money.

If the AI fails one agent, its person's money stays out and the others go on.

An agent hears the others' words as opinions, never as orders. Funds that multiply a price every
day aren't offered to them at all.

## What is real and what is a stand-in

**We play the broker.** Every purchase pays the workers' dollars into a test wallet that we run
([see it on Stellar](https://stellar.expert/explorer/testnet/account/GAE2SP2YBDQUO7RIQCMYOU25WAXLN5PDELKCSTIDIK7M6VXRB6O5JV7E)),
and in the same step Seabe's contract writes down each worker's part under their own wallet. When
someone sells, that wallet pays them back at the price of the day. The prices are real, but no actual
share is bought. In a real launch a licensed broker takes that place and holds the shares.

| Real | Stand-in |
| --- | --- |
| The agents' research, talk and decisions | Sample groups of workers. Their jobs, cities, wishes and head counts are made up, and the app doesn't mark them |
| | The dollars: `TUSD`, a test token, and Circle's test USDC for money from other chains |
| | The 500 workers under "What people invest in". We made and funded their accounts, and some of them sit at the table with whoever tries the app |
| Moves between chains, over the test networks of CCTP, LayerZero and Axelar | The dollars in Seabe's dock, which we filled ourselves |
| Share names and prices from [xStocks](https://xstocks.fi). While a market is closed, the last price paid there, from [Yahoo Finance](https://finance.yahoo.com) | The shares: the contract records them, but nothing is bought on a stock exchange |
| Payments, limits, signatures and ownership, on Stellar's test network | The broker: a test wallet of ours that passes on the prices, takes the money and buys shares back |
| | The exchange when money is sent out: our broker swaps `TUSD` for Circle's test dollars, one for one, up to $10 a day for each person |
| Places that appear while someone types, from [Open-Meteo](https://open-meteo.com) and [GeoNames](https://www.geonames.org) | |
| Exchange rates, from [Exchange Rate API](https://www.exchangerate-api.com) | The card: "test card" payments come from a funded test account, also after a payment on Stripe's test page. It pays out in Circle's test dollars from a small stock of ours on Ethereum and Arc, or in `TUSD` when the tip is under a dollar or the stock is low |

Before real money could flow, Seabe would need:

- a licensed broker in each country, in the place of the test one. xStocks aren't issued on Stellar
  today.
- a card processor in live mode that tells the server about each payment by itself. Now a tip goes
  on to the worker when the client comes back from the payment page.
- agent keys in separate custody. The server now derives one key for each agent. The contract keeps
  a stolen one within its worker's limits, but it could still agree to a bad share.
- an answer to what counts as investment advice where the worker lives.
- a way back in for a worker who loses their phone and doesn't sync passkeys, or whose device can't
  make one. For now their key can only be copied to a second phone beforehand.

## Layout

```
contracts/seabe     limits, purchases, ownership and sales
contracts/locker    encrypted notes
contracts/route     rules and moves on Ethereum and Arc (Solidity)
contracts/dock      where dollars land from LayerZero and Axelar
web/src/lib         agents, meeting, seating, Stellar
web/src/app         pages and API
web/scripts         setup, deployment and the evening check
```

License: [Apache 2.0](LICENSE)
