#![no_std]
//! Seabe: a sponsor abroad matches a share of what a family member spends at
//! home, and the family member ends up owning shares in the companies they buy
//! from.
//!
//! An AI agent reads the purchases and decides which company to buy. This
//! contract is the part the agent cannot argue with: it holds the money, caps
//! what can be spent, accepts each payment once, pays nobody but the broker,
//! and never promises more shares than the broker says it holds.
//!
//! Money can come from another blockchain. Each plan has its own deposit
//! address, so whatever arrives there can only ever be credited to that plan.

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    deploy::DeployerWithAddress, token, Address, BytesN, ContractExecutable, Env, Symbol, Vec,
};

/// Shares are counted in millionths, so 1_000_000 is one whole share.
pub const SHARE_UNIT: i128 = 1_000_000;
/// The sponsor's cap applies to each 30-day period from the plan's start.
pub const PERIOD_SECONDS: u64 = 30 * 24 * 60 * 60;
const BPS: i128 = 10_000;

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
    /// This payment has already been matched.
    ReceiptUsed = 5,
    /// The purchase is larger than the sponsor said could be genuine.
    PurchaseTooLarge = 6,
    /// Nothing is left of this period's cap.
    CapReached = 7,
    /// The plan has too little money for this match.
    NotEnoughFunds = 8,
    /// The broker has not listed this company.
    NotListed = 9,
    /// The broker's price is too old to trade on.
    StalePrice = 10,
    /// The broker does not hold enough shares to back this purchase.
    NotBacked = 11,
    /// The price moved past what the agent agreed to, or the match is too
    /// small to buy anything.
    TooFewShares = 12,
    /// Plans can't be held in this token.
    TokenNotAccepted = 13,
    /// Nothing has arrived at the plan's deposit address.
    NothingToCollect = 14,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub agent: Address,
    pub broker: Address,
    /// Dollar tokens a plan can be held in, all with 7 decimals.
    pub tokens: Vec<Address>,
    /// Code of the `inbox` contract that lives at each plan's deposit address.
    pub inbox_wasm: BytesN<32>,
    /// Oldest broker price the contract will trade on, in seconds.
    pub max_price_age: u64,
}

/// What the sponsor allows. Only the sponsor can change it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rule {
    /// Share of each purchase to match, in hundredths of a percent.
    pub match_bps: u32,
    /// Most that can be invested in one period.
    pub period_cap: i128,
    /// Purchases above this are refused outright.
    pub max_purchase: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Plan {
    pub sponsor: Address,
    pub member: Address,
    pub token: Address,
    pub rule: Rule,
    /// A lower cap the family member has chosen, if any.
    pub member_cap: Option<i128>,
    pub balance: i128,
    pub started_at: u64,
    /// The period `spent` belongs to, counted from `started_at`.
    pub period: u64,
    pub spent: i128,
    pub paused: bool,
}

impl Plan {
    /// Most that can be invested in one period: the lower of the two caps.
    fn cap(&self) -> i128 {
        self.member_cap
            .map_or(self.rule.period_cap, |cap| cap.min(self.rule.period_cap))
    }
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
    Receipt(BytesN<32>),
}

#[contractclient(name = "InboxClient")]
pub trait InboxInterface {
    fn sweep(env: Env, token: Address) -> i128;
}

#[contractevent]
pub struct PlanCreated {
    #[topic]
    pub id: u32,
    pub sponsor: Address,
    pub member: Address,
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
    pub amount: i128,
    pub shares: i128,
    pub receipt: BytesN<32>,
    /// Fingerprint of the agent's proof that this company owns the shop.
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

    /// Opens a plan for `member`, held in `token`. The first deposit can be
    /// zero if the money will come through the plan's deposit address.
    pub fn create_plan(
        env: Env,
        sponsor: Address,
        member: Address,
        token: Address,
        rule: Rule,
        deposit: i128,
    ) -> Result<u32, Error> {
        sponsor.require_auth();
        check_rule(&rule)?;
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
            member: member.clone(),
            token: token.clone(),
            rule,
            member_cap: None,
            balance: deposit,
            started_at: env.ledger().timestamp(),
            period: 0,
            spent: 0,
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
            member,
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
        check_rule(&rule)?;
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

    /// The member can hold investing below the sponsor's cap, or stop it with
    /// zero. `None` goes back to the sponsor's cap. They can never raise it.
    pub fn set_member_cap(env: Env, id: u32, cap: Option<i128>) -> Result<(), Error> {
        let mut plan = plan(&env, id)?;
        plan.member.require_auth();
        if cap.is_some_and(|cap| cap < 0) {
            return Err(Error::InvalidAmount);
        }
        plan.member_cap = cap;
        save(&env, &DataKey::Plan(id), &plan);
        Ok(())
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

    /// Matches one purchase. The agent chooses the company; everything else is
    /// decided by the sponsor's rule and the broker's report.
    ///
    /// `receipt` is a keyed fingerprint of the payment message, `evidence` a
    /// fingerprint of the proof that `ticker` owns the shop, and `min_shares`
    /// the fewest shares the agent accepts at the price it saw.
    pub fn invest(
        env: Env,
        id: u32,
        receipt: BytesN<32>,
        purchase: i128,
        ticker: Symbol,
        evidence: BytesN<32>,
        min_shares: i128,
    ) -> Result<Investment, Error> {
        let config = config(&env);
        config.agent.require_auth();

        let mut plan = plan(&env, id)?;
        if plan.paused {
            return Err(Error::PlanPaused);
        }
        let receipt_key = DataKey::Receipt(receipt.clone());
        if env.storage().persistent().has(&receipt_key) {
            return Err(Error::ReceiptUsed);
        }
        if purchase <= 0 {
            return Err(Error::InvalidAmount);
        }
        if purchase > plan.rule.max_purchase {
            return Err(Error::PurchaseTooLarge);
        }

        roll_period(&env, &mut plan);
        let left = plan.cap() - plan.spent;
        if left <= 0 {
            return Err(Error::CapReached);
        }
        let amount = (purchase * plan.rule.match_bps as i128 / BPS).min(left);
        if amount > plan.balance {
            return Err(Error::NotEnoughFunds);
        }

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

        plan.balance -= amount;
        plan.spent += amount;
        listing.issued += shares;
        let holding_key = DataKey::Holding(plan.member.clone(), ticker.clone());
        let holding: i128 = load(&env, &holding_key).unwrap_or(0);
        save(&env, &DataKey::Plan(id), &plan);
        save(&env, &listing_key, &listing);
        save(&env, &holding_key, &(holding + shares));
        save(&env, &receipt_key, &id);

        token::Client::new(&env, &plan.token).transfer(
            &env.current_contract_address(),
            &config.broker,
            &amount,
        );
        Invested {
            id,
            ticker,
            amount,
            shares,
            receipt,
            evidence,
        }
        .publish(&env);
        Ok(Investment { amount, shares })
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
        let mut plan = plan(&env, id)?;
        let inbox = inbox(&env, id);
        let address = inbox.deployed_address();
        if token::Client::new(&env, &plan.token).balance(&address) == 0 {
            return Err(Error::NothingToCollect);
        }
        if !address.exists() {
            inbox.deploy_contract(
                ContractExecutable::Wasm(config(&env).inbox_wasm),
                (env.current_contract_address(),),
            );
        }
        let amount = InboxClient::new(&env, &address).sweep(&plan.token);
        plan.balance += amount;
        save(&env, &DataKey::Plan(id), &plan);
        Collected { id, amount }.publish(&env);
        Ok(amount)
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

    pub fn is_receipt_used(env: Env, receipt: BytesN<32>) -> bool {
        env.storage().persistent().has(&DataKey::Receipt(receipt))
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

fn check_rule(rule: &Rule) -> Result<(), Error> {
    let valid = (1..=BPS as u32).contains(&rule.match_bps)
        && rule.period_cap > 0
        && rule.max_purchase > 0
        // Keeps `purchase * match_bps` far away from overflow.
        && rule.max_purchase <= i64::MAX as i128;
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
