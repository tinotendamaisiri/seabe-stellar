#![no_std]
//! Seabe: a family in several countries keeps one pot of dollars. The family
//! sets what an hour in an app or a thousand AI tokens is worth to it, and the
//! person who spent that time ends up owning shares in the company behind it.
//!
//! An AI agent reads how much each app was used and finds the company that owns
//! it. This contract is the part the agent cannot argue with: it holds the money
//! and the family's rates, works out what the usage is worth, caps what each
//! person can use, pays for each minute and token once, and pays nobody but the
//! brokers.
//!
//! Money crosses blockchains in both directions over Circle's CCTP. Each pot
//! has its own deposit address, so whatever arrives there can only be credited
//! to that pot. Money going out carries its order with it, written here: the
//! desk on the other side buys exactly that, or sends the money back.

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    deploy::DeployerWithAddress, token, xdr::ToXdr, Address, Bytes, BytesN, ContractExecutable,
    Env, Map, Symbol, Vec,
};

/// Shares are counted in millionths, so 1_000_000 is one whole share.
pub const SHARE_UNIT: i128 = 1_000_000;
/// Every cap applies to each 30-day period from the plan's start.
pub const PERIOD_SECONDS: u64 = 30 * 24 * 60 * 60;
const BPS: i128 = 10_000;

/// CCTP moves dollars with 6 decimals; Stellar keeps 7.
const CCTP_STEP: i128 = 10;
/// Wait until the burn is final. This is the slower kind of transfer, and free.
const FINALIZED: u32 = 2_000;

/// Devices that can count for one person, company and day.
const MAX_SOURCES: u32 = 20;

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    PlanNotFound = 1,
    InvalidAmount = 2,
    InvalidRule = 3,
    /// The sponsor or the agent has paused this plan.
    PlanPaused = 4,
    /// This much use of this app on this day has already been paid for.
    AlreadyCounted = 5,
    /// The app was used past the point where the family stops paying for it.
    DailyMaxReached = 6,
    /// Nothing is left of this period's cap.
    CapReached = 7,
    /// The plan has too little money for this use.
    NotEnoughFunds = 8,
    /// The broker has not listed this company.
    NotListed = 9,
    /// The broker's price is too old to trade on.
    StalePrice = 10,
    /// The broker does not hold enough shares to back this.
    NotBacked = 11,
    /// The price moved past what the agent agreed to, or the amount is too
    /// small to buy anything.
    TooFewShares = 12,
    /// Plans can't be held in this token.
    TokenNotAccepted = 13,
    /// Nothing has arrived at the plan's deposit address.
    NothingToCollect = 14,
    /// This person is not part of the family.
    NotInFamily = 15,
    /// No broker works in this market, or it is not reached this way.
    UnknownMarket = 16,
    /// The family set no rate for this kind of use.
    NoRate = 17,
    /// More devices than one person plausibly has.
    TooManySources = 18,
}

/// A broker's contract on another blockchain, as CCTP addresses it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Desk {
    pub domain: u32,
    pub address: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub agent: Address,
    /// The broker for the home market, who is paid on Stellar.
    pub broker: Address,
    pub home: Symbol,
    /// Every other market, and where its broker is. Fixed for good, so the
    /// agent can never point money at a new address.
    pub desks: Map<Symbol, Desk>,
    /// Circle's contract that burns dollars here to mint them elsewhere.
    pub messenger: Address,
    /// Dollar tokens a plan can be held in, all with 7 decimals.
    pub tokens: Vec<Address>,
    /// Code of the `inbox` contract that lives at each plan's deposit address.
    pub inbox_wasm: BytesN<32>,
    /// Oldest broker price the contract will trade on, in seconds.
    pub max_price_age: u64,
}

/// When something was in front on one day: 1,440 bits, one for each minute.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Minutes {
    pub day: BytesN<32>,
    pub seen: BytesN<180>,
}

/// Tokens that one device counted on one day.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Tokens {
    pub day: BytesN<32>,
    pub units: u64,
}

/// Something for Seabe to remember, kept under a fingerprint.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Note {
    pub about: BytesN<32>,
    pub sealed: Bytes,
}

/// What one kind of use is worth to the family, such as minutes or AI tokens.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rate {
    /// What `per` units earn, in token units.
    pub price: i128,
    pub per: u32,
    /// Units that count per person, app and day. Going past it earns nothing,
    /// so the pot never pays anyone to keep scrolling.
    pub daily_max: u64,
}

/// What the sponsor allows. Only the sponsor can change it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rule {
    pub rates: Map<Symbol, Rate>,
    /// Most that can be invested in one period.
    pub period_cap: i128,
    /// How the cap is divided between markets, in hundredths of a percent.
    pub split: Map<Symbol, u32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Plan {
    pub sponsor: Address,
    pub members: Vec<Address>,
    pub token: Address,
    pub rule: Rule,
    /// Lower caps that family members have chosen for themselves.
    pub member_caps: Map<Address, i128>,
    pub balance: i128,
    pub started_at: u64,
    /// The period the spending below belongs to, counted from `started_at`.
    pub period: u64,
    pub spent: i128,
    pub spent_by_market: Map<Symbol, i128>,
    pub spent_by_member: Map<Address, i128>,
    pub paused: bool,
}

impl Plan {
    /// What is left this period for `member` to use in `market`: the least of
    /// what the pot, the market and the member's own cap still allow.
    fn left(&self, member: &Address, market: &Symbol) -> i128 {
        let cap = self.rule.period_cap;
        let share = self.rule.split.get(market.clone()).unwrap_or(0) as i128;
        let in_market = self.spent_by_market.get(market.clone()).unwrap_or(0);
        let by_member = self.spent_by_member.get(member.clone()).unwrap_or(0);
        let own_cap = self.member_caps.get(member.clone()).unwrap_or(cap);
        (cap - self.spent)
            .min(cap * share / BPS - in_market)
            .min(own_cap - by_member)
    }
}

/// How much one person used one app on one day, and the share that owns it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Usage {
    pub member: Address,
    /// Which of the family's rates applies.
    pub kind: Symbol,
    /// Keyed fingerprint of the person, the app and the day.
    pub day: BytesN<32>,
    /// The day's total so far. Only what is new since the last report counts.
    pub units: u64,
    pub ticker: Symbol,
    /// Fingerprint of the agent's proof that `ticker` owns the app.
    pub evidence: BytesN<32>,
    /// Fewest shares the agent accepts, at the price it saw.
    pub min_shares: i128,
}

/// One company, as the broker reports it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Listing {
    /// Price of one whole share, in token units.
    pub price: i128,
    /// Shares the broker says it holds for Seabe families.
    pub held: i128,
    /// Shares this contract has promised to families.
    pub issued: i128,
    pub updated_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Investment {
    pub amount: i128,
    pub shares: i128,
}

#[contracttype]
enum DataKey {
    Config,
    NextId,
    Plan(u32),
    Listing(Symbol),
    Holding(Address, Symbol),
    /// Units already paid for, by the fingerprint of the day.
    Counted(BytesN<32>),
    /// What each device counted, by the fingerprint of the day.
    Reported(BytesN<32>),
    /// Which minutes of a day were spent, one bit for each.
    Minutes(BytesN<32>),
    /// Something kept for one person, sealed.
    Note(BytesN<32>),
    /// What the agent learned about who owns an app.
    Known(BytesN<32>),
    /// The share a family picked for an app, by the app's fingerprint.
    Choice(u32, BytesN<32>),
}

#[contractclient(name = "InboxClient")]
pub trait InboxInterface {
    fn sweep(env: Env, token: Address) -> i128;
    fn settle(env: Env, channel: Address, amount: i128, sig: BytesN<64>);
}

#[contractclient(name = "MessengerClient")]
pub trait MessengerInterface {
    #[allow(clippy::too_many_arguments)]
    fn deposit_for_burn_with_hook(
        env: Env,
        caller: Address,
        amount: i128,
        destination_domain: u32,
        mint_recipient: BytesN<32>,
        burn_token: Address,
        destination_caller: BytesN<32>,
        max_fee: i128,
        min_finality_threshold: u32,
        hook_data: Bytes,
    );
}

#[contractevent]
pub struct PlanCreated {
    #[topic]
    pub id: u32,
    pub sponsor: Address,
    pub members: Vec<Address>,
}

#[contractevent]
pub struct Collected {
    #[topic]
    pub id: u32,
    pub amount: i128,
}

#[contractevent]
pub struct Invested {
    #[topic]
    pub id: u32,
    #[topic]
    pub ticker: Symbol,
    pub member: Address,
    pub amount: i128,
    pub shares: i128,
    pub receipt: BytesN<32>,
    pub evidence: BytesN<32>,
}

/// Dollars left for another market. Its desk reports the shares.
#[contractevent]
pub struct SentAbroad {
    #[topic]
    pub id: u32,
    #[topic]
    pub ticker: Symbol,
    pub market: Symbol,
    pub member: Address,
    pub amount: i128,
    pub receipt: BytesN<32>,
    pub evidence: BytesN<32>,
}

#[contractevent]
pub struct PauseChanged {
    #[topic]
    pub id: u32,
    pub paused: bool,
}

#[contractevent]
pub struct HoldingsReported {
    #[topic]
    pub ticker: Symbol,
    pub price: i128,
    pub held: i128,
    pub issued: i128,
}

#[contract]
pub struct Seabe;

#[contractimpl]
impl Seabe {
    pub fn __constructor(env: Env, config: Config) {
        let store = env.storage().instance();
        store.set(&DataKey::Config, &config);
        store.set(&DataKey::NextId, &0u32);
    }

    // ---- Sponsor ----

    /// Opens a pot for `members`, held in `token`. The first deposit can be
    /// zero if the money will come through the plan's deposit address.
    pub fn create_plan(
        env: Env,
        sponsor: Address,
        members: Vec<Address>,
        token: Address,
        rule: Rule,
        deposit: i128,
    ) -> Result<u32, Error> {
        sponsor.require_auth();
        check_rule(&env, &rule)?;
        if members.is_empty() {
            return Err(Error::NotInFamily);
        }
        if deposit < 0 {
            return Err(Error::InvalidAmount);
        }
        if !config(&env).tokens.contains(&token) {
            return Err(Error::TokenNotAccepted);
        }
        let store = env.storage().instance();
        let id: u32 = store.get(&DataKey::NextId).unwrap();
        store.set(&DataKey::NextId, &(id + 1));
        let plan = Plan {
            sponsor: sponsor.clone(),
            members: members.clone(),
            token: token.clone(),
            rule,
            member_caps: Map::new(&env),
            balance: deposit,
            started_at: env.ledger().timestamp(),
            period: 0,
            spent: 0,
            spent_by_market: Map::new(&env),
            spent_by_member: Map::new(&env),
            paused: false,
        };
        save(&env, &DataKey::Plan(id), &plan);
        if deposit > 0 {
            token::Client::new(&env, &token).transfer(
                &sponsor,
                env.current_contract_address(),
                &deposit,
            );
        }
        PlanCreated {
            id,
            sponsor,
            members,
        }
        .publish(&env);
        Ok(id)
    }

    pub fn top_up(env: Env, id: u32, amount: i128) -> Result<(), Error> {
        let mut plan = plan(&env, id)?;
        plan.sponsor.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        plan.balance += amount;
        save(&env, &DataKey::Plan(id), &plan);
        token::Client::new(&env, &plan.token).transfer(
            &plan.sponsor,
            env.current_contract_address(),
            &amount,
        );
        Ok(())
    }

    pub fn set_rule(env: Env, id: u32, rule: Rule) -> Result<(), Error> {
        let mut plan = plan(&env, id)?;
        plan.sponsor.require_auth();
        check_rule(&env, &rule)?;
        plan.rule = rule;
        save(&env, &DataKey::Plan(id), &plan);
        Ok(())
    }

    /// Only the sponsor can pause and resume freely.
    pub fn set_paused(env: Env, id: u32, paused: bool) -> Result<(), Error> {
        let mut plan = plan(&env, id)?;
        plan.sponsor.require_auth();
        set_paused(&env, id, &mut plan, paused);
        Ok(())
    }

    /// Returns all unspent money to the sponsor, at any time.
    pub fn withdraw(env: Env, id: u32) -> Result<i128, Error> {
        let mut plan = plan(&env, id)?;
        plan.sponsor.require_auth();
        let amount = plan.balance;
        if amount == 0 {
            return Err(Error::NotEnoughFunds);
        }
        plan.balance = 0;
        save(&env, &DataKey::Plan(id), &plan);
        token::Client::new(&env, &plan.token).transfer(
            &env.current_contract_address(),
            &plan.sponsor,
            &amount,
        );
        Ok(amount)
    }

    // ---- Family member ----

    /// A member can keep their own amount below the pot's cap, or stop them
    /// with zero. `None` lifts it again. They can never raise the pot's cap.
    pub fn set_member_cap(
        env: Env,
        id: u32,
        member: Address,
        cap: Option<i128>,
    ) -> Result<(), Error> {
        member.require_auth();
        let mut plan = plan(&env, id)?;
        if !plan.members.contains(&member) {
            return Err(Error::NotInFamily);
        }
        match cap {
            Some(cap) if cap < 0 => return Err(Error::InvalidAmount),
            Some(cap) => plan.member_caps.set(member, cap),
            None => {
                plan.member_caps.remove(member);
            }
        }
        save(&env, &DataKey::Plan(id), &plan);
        Ok(())
    }

    /// A member picks the share for an app whose owner can't be bought or
    /// proven. The agent asks, but only a member can answer.
    pub fn choose(
        env: Env,
        id: u32,
        member: Address,
        app: BytesN<32>,
        ticker: Symbol,
    ) -> Result<(), Error> {
        member.require_auth();
        if !plan(&env, id)?.members.contains(&member) {
            return Err(Error::NotInFamily);
        }
        save(&env, &DataKey::Choice(id, app), &ticker);
        Ok(())
    }

    /// Notes who owns an app, in JSON. One table for every family, so that an
    /// app is only ever looked up for the first person who uses it.
    pub fn learn(env: Env, app: BytesN<32>, found: Bytes) {
        config(&env).agent.require_auth();
        save(&env, &DataKey::Known(app), &found);
    }

    // ---- Broker ----

    /// The broker reports a company's price and how many shares it holds.
    pub fn report_holdings(env: Env, ticker: Symbol, price: i128, held: i128) -> Result<(), Error> {
        config(&env).broker.require_auth();
        if price <= 0 || held < 0 {
            return Err(Error::InvalidAmount);
        }
        let key = DataKey::Listing(ticker.clone());
        let issued = load::<Listing>(&env, &key).map_or(0, |l| l.issued);
        let listing = Listing {
            price,
            held,
            issued,
            updated_at: env.ledger().timestamp(),
        };
        save(&env, &key, &listing);
        HoldingsReported {
            ticker,
            price,
            held,
            issued,
        }
        .publish(&env);
        Ok(())
    }

    // ---- Agent ----

    /// Turns use of one app into shares in the home market. What was used picks
    /// the company; the family's rule and the broker's report decide the rest.
    pub fn invest(env: Env, id: u32, usage: Usage) -> Result<Investment, Error> {
        let config = config(&env);
        config.agent.require_auth();
        let (plan, amount) = spend(&env, id, &config.home, &usage, 1)?;
        let receipt = receipt(&env, &usage);
        let Usage {
            member,
            ticker,
            evidence,
            min_shares,
            ..
        } = usage;

        let listing_key = DataKey::Listing(ticker.clone());
        let mut listing: Listing = load(&env, &listing_key).ok_or(Error::NotListed)?;
        if env.ledger().timestamp() - listing.updated_at > config.max_price_age {
            return Err(Error::StalePrice);
        }
        let shares = amount * SHARE_UNIT / listing.price;
        if shares <= 0 || shares < min_shares {
            return Err(Error::TooFewShares);
        }
        if listing.issued + shares > listing.held {
            return Err(Error::NotBacked);
        }
        listing.issued += shares;
        let holding_key = DataKey::Holding(member.clone(), ticker.clone());
        let holding: i128 = load(&env, &holding_key).unwrap_or(0);
        save(&env, &listing_key, &listing);
        save(&env, &holding_key, &(holding + shares));

        token::Client::new(&env, &plan.token).transfer(
            &env.current_contract_address(),
            &config.broker,
            &amount,
        );
        Invested {
            id,
            ticker,
            member,
            amount,
            shares,
            receipt,
            evidence,
        }
        .publish(&env);
        Ok(Investment { amount, shares })
    }

    /// Turns use of one app into shares in a market on another blockchain. The
    /// dollars travel with an order only this contract can write, so whoever
    /// delivers them can't change what they buy or for whom.
    pub fn invest_abroad(env: Env, id: u32, market: Symbol, usage: Usage) -> Result<i128, Error> {
        let config = config(&env);
        config.agent.require_auth();
        let desk = config
            .desks
            .get(market.clone())
            .ok_or(Error::UnknownMarket)?;
        let (plan, amount) = spend(&env, id, &market, &usage, CCTP_STEP)?;
        if amount == 0 || usage.min_shares <= 0 {
            return Err(Error::TooFewShares);
        }

        let here = env.current_contract_address();
        token::Client::new(&env, &plan.token).approve(
            &here,
            &config.messenger,
            &amount,
            &env.ledger().sequence(),
        );
        let receipt = receipt(&env, &usage);
        let order = order(&env, &usage, &receipt, &inbox(&env, id).deployed_address());
        MessengerClient::new(&env, &config.messenger).deposit_for_burn_with_hook(
            &here,
            &amount,
            &desk.domain,
            &desk.address,
            &plan.token,
            // Nobody but the desk may collect the dollars.
            &desk.address,
            &0,
            &FINALIZED,
            &order,
        );
        SentAbroad {
            id,
            ticker: usage.ticker,
            market,
            member: usage.member,
            amount,
            receipt,
            evidence: usage.evidence,
        }
        .publish(&env);
        Ok(amount)
    }

    /// Takes in one device's report about one person's day, all or nothing:
    /// when each app was in front, how many tokens it used, and a note that
    /// only Seabe can read. Repeating a report changes nothing.
    pub fn report(
        env: Env,
        source: Symbol,
        minutes: Vec<Minutes>,
        tokens: Vec<Tokens>,
        note: Note,
    ) -> Result<(), Error> {
        config(&env).agent.require_auth();
        for Minutes { day, seen } in minutes {
            // The same minute on a phone and a computer is the same bit.
            let key = DataKey::Minutes(day);
            let known = load::<BytesN<180>>(&env, &key).map_or([0; 180], |m| m.to_array());
            let mut all = seen.to_array();
            for (byte, other) in all.iter_mut().zip(known) {
                *byte |= other;
            }
            if all != known {
                save(&env, &key, &BytesN::from_array(&env, &all));
            }
        }
        for Tokens { day, units } in tokens {
            // Each device replaces its own number, which can only go up.
            let key = DataKey::Reported(day);
            let mut reported: Map<Symbol, u64> = load(&env, &key).unwrap_or(Map::new(&env));
            if reported.len() >= MAX_SOURCES && !reported.contains_key(source.clone()) {
                return Err(Error::TooManySources);
            }
            if units > reported.get(source.clone()).unwrap_or(0) {
                reported.set(source.clone(), units);
                save(&env, &key, &reported);
            }
        }
        save(&env, &DataKey::Note(note.about), &note.sealed);
        Ok(())
    }

    /// Keeps a note that only Seabe can read, such as which devices a person
    /// connected.
    pub fn keep(env: Env, note: Note) {
        config(&env).agent.require_auth();
        save(&env, &DataKey::Note(note.about), &note.sealed);
    }

    /// The agent can stop a plan when something looks wrong, but only the
    /// sponsor can start it again.
    pub fn agent_pause(env: Env, id: u32) -> Result<(), Error> {
        config(&env).agent.require_auth();
        let mut plan = plan(&env, id)?;
        set_paused(&env, id, &mut plan, true);
        Ok(())
    }

    // ---- Anyone ----

    /// Where to send money for this plan, from another blockchain or from any
    /// Stellar wallet. The address works before anything is deployed to it.
    pub fn deposit_address(env: Env, id: u32) -> Result<Address, Error> {
        plan(&env, id)?;
        Ok(inbox(&env, id).deployed_address())
    }

    /// Credits the plan with whatever has arrived at its deposit address. Safe
    /// for anyone to call, because the money can't go anywhere else.
    pub fn collect(env: Env, id: u32) -> Result<i128, Error> {
        let plan = plan(&env, id)?;
        let address = inbox(&env, id).deployed_address();
        if token::Client::new(&env, &plan.token).balance(&address) == 0 {
            return Err(Error::NothingToCollect);
        }
        credit(&env, id, plan, &open_inbox(&env, id))
    }

    /// Collects token-by-token payments. Whoever uses an AI tool signs a new
    /// total every few seconds, away from the blockchain and without fees; this
    /// brings in everything the latest signature covers, in one transaction.
    /// The channel must name this plan's deposit address as its recipient.
    pub fn settle(
        env: Env,
        id: u32,
        channel: Address,
        total: i128,
        sig: BytesN<64>,
    ) -> Result<i128, Error> {
        let plan = plan(&env, id)?;
        let inbox = open_inbox(&env, id);
        inbox.settle(&channel, &total, &sig);
        credit(&env, id, plan, &inbox)
    }

    pub fn get_config(env: Env) -> Config {
        config(&env)
    }

    pub fn plan_count(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::NextId).unwrap()
    }

    /// The plan as it stands now, with last period's spending cleared.
    pub fn get_plan(env: Env, id: u32) -> Result<Plan, Error> {
        let mut plan = plan(&env, id)?;
        roll_period(&env, &mut plan);
        Ok(plan)
    }

    pub fn get_listing(env: Env, ticker: Symbol) -> Result<Listing, Error> {
        load(&env, &DataKey::Listing(ticker)).ok_or(Error::NotListed)
    }

    /// Millionths of a share of `ticker` that `member` owns.
    pub fn get_holding(env: Env, member: Address, ticker: Symbol) -> i128 {
        load(&env, &DataKey::Holding(member, ticker)).unwrap_or(0)
    }

    /// Units of one day's use of one app that have been paid for.
    pub fn get_counted(env: Env, day: BytesN<32>) -> u64 {
        load(&env, &DataKey::Counted(day)).unwrap_or(0)
    }

    /// Who owns an app, if anyone's app led there before.
    pub fn get_known(env: Env, app: BytesN<32>) -> Option<Bytes> {
        load(&env, &DataKey::Known(app))
    }

    /// The share this family picked for an app, if it was asked.
    pub fn get_choice(env: Env, id: u32, app: BytesN<32>) -> Option<Symbol> {
        load(&env, &DataKey::Choice(id, app))
    }

    /// How many minutes of a day all devices together have seen.
    pub fn get_minutes(env: Env, day: BytesN<32>) -> u32 {
        load::<BytesN<180>>(&env, &DataKey::Minutes(day)).map_or(0, |seen| {
            seen.to_array().iter().map(|byte| byte.count_ones()).sum()
        })
    }

    pub fn get_note(env: Env, about: BytesN<32>) -> Option<Bytes> {
        load(&env, &DataKey::Note(about))
    }

    /// What each device has counted for one day.
    pub fn get_reported(env: Env, day: BytesN<32>) -> Map<Symbol, u64> {
        load(&env, &DataKey::Reported(day)).unwrap_or(Map::new(&env))
    }

    /// Whether the broker still holds every share promised to families.
    pub fn is_backed(env: Env, ticker: Symbol) -> Result<bool, Error> {
        let listing = Self::get_listing(env, ticker)?;
        Ok(listing.issued <= listing.held)
    }
}

/// The deposit address of plan `id`, which only this contract can deploy to.
fn inbox(env: &Env, id: u32) -> DeployerWithAddress {
    let mut salt = [0u8; 32];
    salt[28..].copy_from_slice(&id.to_be_bytes());
    env.deployer()
        .with_current_contract(BytesN::from_array(env, &salt))
}

/// The contract at the plan's deposit address, put there on first use.
fn open_inbox(env: &Env, id: u32) -> InboxClient<'_> {
    let inbox = inbox(env, id);
    let address = inbox.deployed_address();
    if !address.exists() {
        inbox.deploy_contract(
            ContractExecutable::Wasm(config(env).inbox_wasm),
            (env.current_contract_address(),),
        );
    }
    InboxClient::new(env, &address)
}

/// Moves what the deposit address holds into the pot.
fn credit(env: &Env, id: u32, mut plan: Plan, inbox: &InboxClient) -> Result<i128, Error> {
    let amount = inbox.sweep(&plan.token);
    if amount == 0 {
        return Err(Error::NothingToCollect);
    }
    plan.balance += amount;
    save(env, &DataKey::Plan(id), &plan);
    Collected { id, amount }.publish(env);
    Ok(amount)
}

/// Works out what the new use is worth, applies every limit and takes the money
/// out of the pot. It is rounded down to a multiple of `step`. An error later
/// in the same call undoes all of this.
fn spend(
    env: &Env,
    id: u32,
    market: &Symbol,
    usage: &Usage,
    step: i128,
) -> Result<(Plan, i128), Error> {
    let mut plan = plan(env, id)?;
    if plan.paused {
        return Err(Error::PlanPaused);
    }
    if !plan.members.contains(&usage.member) {
        return Err(Error::NotInFamily);
    }
    let rate = plan
        .rule
        .rates
        .get(usage.kind.clone())
        .ok_or(Error::NoRate)?;
    if usage.units == 0 {
        return Err(Error::InvalidAmount);
    }
    let day = DataKey::Counted(usage.day.clone());
    let counted: u64 = load(env, &day).unwrap_or(0);
    if usage.units <= counted {
        return Err(Error::AlreadyCounted);
    }
    let new = usage.units.min(rate.daily_max) - counted.min(rate.daily_max);
    if new == 0 {
        return Err(Error::DailyMaxReached);
    }

    roll_period(env, &mut plan);
    let left = plan.left(&usage.member, market);
    if left <= 0 {
        return Err(Error::CapReached);
    }
    let amount = (new as i128 * rate.price / rate.per as i128).min(left);
    let amount = amount - amount % step;
    if amount > plan.balance {
        return Err(Error::NotEnoughFunds);
    }
    plan.balance -= amount;
    plan.spent += amount;
    add(&mut plan.spent_by_market, market, amount);
    add(&mut plan.spent_by_member, &usage.member, amount);
    save(env, &DataKey::Plan(id), &plan);
    save(env, &day, &usage.units);
    Ok((plan, amount))
}

/// Names one order: the day's fingerprint followed by the units, hashed. A
/// later report for the same day has more units, so it gets another name.
fn receipt(env: &Env, usage: &Usage) -> BytesN<32> {
    let mut bytes = Bytes::from(usage.day.clone());
    bytes.extend_from_array(&usage.units.to_be_bytes());
    env.crypto().sha256(&bytes).to_bytes()
}

fn add<K>(totals: &mut Map<K, i128>, key: &K, amount: i128)
where
    K: Clone
        + soroban_sdk::IntoVal<Env, soroban_sdk::Val>
        + soroban_sdk::TryFromVal<Env, soroban_sdk::Val>,
{
    let total = totals.get(key.clone()).unwrap_or(0);
    totals.set(key.clone(), total + amount);
}

/// What a desk abroad needs to know, 192 bytes in a fixed order: the member's
/// address (56), the ticker (32), the fewest shares to accept (16), the receipt
/// (32), and the deposit address to send the money back to (56).
fn order(env: &Env, usage: &Usage, receipt: &BytesN<32>, refund_to: &Address) -> Bytes {
    let mut order = Bytes::new(env);
    order.append(&text(env, &usage.member));
    order.append(&symbol(env, &usage.ticker));
    order.extend_from_array(&usage.min_shares.to_be_bytes());
    order.append(receipt.as_ref());
    order.append(&text(env, refund_to));
    order
}

/// An address as people write it: 56 letters and digits.
fn text(env: &Env, address: &Address) -> Bytes {
    let mut letters = [0u8; 56];
    address.to_string().copy_into_slice(&mut letters);
    Bytes::from_array(env, &letters)
}

/// A symbol's letters, filled up with zeros to 32 bytes.
fn symbol(env: &Env, symbol: &Symbol) -> Bytes {
    // XDR puts 4 bytes of type and 4 of length in front of the letters.
    let xdr = symbol.to_xdr(env);
    let length = xdr.get_unchecked(7) as u32;
    let mut letters = xdr.slice(8..8 + length);
    letters.append(&Bytes::from_array(env, &[0; 32]));
    letters.slice(..32)
}

fn check_rule(env: &Env, rule: &Rule) -> Result<(), Error> {
    let config = config(env);
    let mut total = 0;
    for (market, share) in rule.split.iter() {
        if market != config.home && !config.desks.contains_key(market) {
            return Err(Error::UnknownMarket);
        }
        total += share as i128;
    }
    let rates = !rule.rates.is_empty()
        && rule.rates.values().iter().all(|rate| {
            // Keeps `units * price` far away from overflow.
            (1..=i64::MAX as i128).contains(&rate.price) && rate.per > 0 && rate.daily_max > 0
        });
    let valid = rates
        && rule.period_cap > 0
        && total == BPS
        // Keeps `period_cap * share` far away from overflow.
        && rule.period_cap <= i64::MAX as i128;
    if valid {
        Ok(())
    } else {
        Err(Error::InvalidRule)
    }
}

/// Clears `spent` once a new 30-day period has begun.
fn roll_period(env: &Env, plan: &mut Plan) {
    let period = (env.ledger().timestamp() - plan.started_at) / PERIOD_SECONDS;
    if period != plan.period {
        plan.period = period;
        plan.spent = 0;
        plan.spent_by_market = Map::new(env);
        plan.spent_by_member = Map::new(env);
    }
}

fn set_paused(env: &Env, id: u32, plan: &mut Plan, paused: bool) {
    plan.paused = paused;
    save(env, &DataKey::Plan(id), plan);
    PauseChanged { id, paused }.publish(env);
}

fn config(env: &Env) -> Config {
    let store = env.storage().instance();
    store.extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    store.get(&DataKey::Config).unwrap()
}

fn plan(env: &Env, id: u32) -> Result<Plan, Error> {
    load(env, &DataKey::Plan(id)).ok_or(Error::PlanNotFound)
}

fn load<T: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(env: &Env, key: &DataKey) -> Option<T> {
    env.storage().persistent().get(key)
}

fn save<T: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &DataKey, value: &T) {
    let store = env.storage().persistent();
    store.set(key, value);
    store.extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

#[cfg(test)]
mod test;
