#![no_std]
//! Seabe: people who live on tips buy shares together.
//!
//! Tips never come here. A client pays the worker, and the money is the
//! worker's own from that second. When the day ends, the workers' agents meet
//! and talk about which share to buy. This contract is where talk becomes
//! money, and the part no agent can argue with:
//!
//! - Every worker has an agent of their own and signs the limits it works in.
//! - A purchase needs the signature of every agent whose person pays, on the
//!   whole deal: the share, the highest price and what everyone puts in. An
//!   agent that disagrees doesn't sign, and its person's money stays put.
//! - Everybody owns exactly what their own money bought.
//! - The dollars go from the workers straight to the broker. The contract never
//!   holds any, and nobody has the power to pause it, change it or empty it.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN,
    Env, Map, Symbol, Vec,
};

/// Shares are counted in millionths, so 1_000_000 is one whole share.
pub const SHARE_UNIT: i128 = 1_000_000;

const DAY_IN_SECONDS: u64 = 24 * 60 * 60;
const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;

/// The token itself lets the agent spend at most this many days' maximum,
/// until the worker signs their limits again.
const PERMISSION_DAYS: i128 = 90;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
    /// This worker has never set limits, so nobody may spend for them.
    NoLimits = 2,
    /// More than the worker lets their agent spend in a day.
    OverDailyMax = 3,
    /// The worker's account would drop below what they always want to keep.
    BelowKeep = 4,
    /// The broker has no price for this share.
    NotListed = 5,
    /// The broker's price is too old to trade on.
    StalePrice = 6,
    /// The price is above what the agents signed for.
    PriceTooHigh = 7,
    /// Together it is still less than the smallest order the broker takes.
    BelowMinimum = 8,
    /// The amount is too small to buy even a millionth of a share.
    TooFewShares = 9,
    /// This meeting has already bought.
    AlreadyBought = 10,
    /// The worker doesn't own that many shares.
    NotEnoughShares = 11,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// The dollar token workers are tipped in.
    pub token: Address,
    /// Who sells the shares. Dollars can go nowhere else.
    pub broker: Address,
    /// The smallest order the broker takes, in token units.
    pub min_order: i128,
    /// Oldest broker price the contract will trade on, in seconds.
    pub max_price_age: u64,
}

/// What a worker lets their agent do. Only the worker can change it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Limits {
    /// The one key that can agree to a purchase for this worker.
    pub agent: Address,
    /// Most it can spend in one day, in token units. Zero stops it.
    pub daily_max: i128,
    /// What must always stay in the worker's account.
    pub keep: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Person {
    pub worker: Address,
    pub limits: Limits,
}

/// What the agents agreed on.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deal {
    /// Names the meeting. One meeting buys once.
    pub meeting: BytesN<32>,
    /// Fingerprint of everything that was said, so nobody can rewrite it later.
    pub minutes: BytesN<32>,
    pub ticker: Symbol,
    /// The highest price for one whole share that the agents accept.
    pub max_price: i128,
}

/// What one worker puts in.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Part {
    pub worker: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Quote {
    /// Price of one whole share, in token units.
    pub price: i128,
    pub updated_at: u64,
}

/// One share in one worker's name.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Holding {
    /// In millionths of a share.
    pub shares: i128,
    /// What the worker paid for them, in token units.
    pub paid: i128,
}

/// What a worker's agent has spent on the day it last bought.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
struct Spent {
    day: u64,
    amount: i128,
}

#[contracttype]
enum DataKey {
    Config,
    Limits(Address),
    Spent(Address),
    Quote(Symbol),
    Holdings(Address),
    Bought(BytesN<32>),
}

#[contractevent]
pub struct LimitsSet {
    #[topic]
    pub worker: Address,
    pub limits: Limits,
}

/// One for each worker in a purchase.
#[contractevent]
pub struct Bought {
    #[topic]
    pub meeting: BytesN<32>,
    #[topic]
    pub ticker: Symbol,
    #[topic]
    pub worker: Address,
    pub amount: i128,
    pub shares: i128,
}

/// One for each purchase.
#[contractevent]
pub struct Agreed {
    #[topic]
    pub meeting: BytesN<32>,
    #[topic]
    pub ticker: Symbol,
    pub minutes: BytesN<32>,
    pub workers: u32,
    pub total: i128,
    pub price: i128,
}

#[contractevent]
pub struct Sold {
    #[topic]
    pub worker: Address,
    #[topic]
    pub ticker: Symbol,
    pub shares: i128,
    pub amount: i128,
}

#[contract]
pub struct Seabe;

#[contractimpl]
impl Seabe {
    pub fn __constructor(env: Env, config: Config) {
        env.storage().instance().set(&DataKey::Config, &config);
    }

    // ---- Workers ----

    /// Workers name their agents and set or change their limits. Several can
    /// do it in one transaction, and each signs for themselves. This also
    /// opens their account for the dollar token, if it isn't open yet. `until`
    /// is the ledger at which the permission runs out.
    pub fn set_limits(env: Env, people: Vec<Person>, until: u32) -> Result<(), Error> {
        let token = token::StellarAssetClient::new(&env, &config(&env).token);
        for Person { worker, limits } in people {
            worker.require_auth();
            // Keeps `daily_max * PERMISSION_DAYS` far away from overflow.
            if !(0..=i64::MAX as i128).contains(&limits.daily_max) || limits.keep < 0 {
                return Err(Error::InvalidAmount);
            }
            token.trust(&worker);
            token.approve(
                &worker,
                &env.current_contract_address(),
                &(limits.daily_max * PERMISSION_DAYS),
                &until,
            );
            save(&env, &DataKey::Limits(worker.clone()), &limits);
            LimitsSet { worker, limits }.publish(&env);
        }
        Ok(())
    }

    /// Sells shares back to the broker at today's price. Only the worker can,
    /// never their agent, and the dollars go straight to the worker.
    pub fn sell(env: Env, worker: Address, ticker: Symbol, shares: i128) -> Result<i128, Error> {
        worker.require_auth();
        if shares <= 0 {
            return Err(Error::InvalidAmount);
        }
        let config = config(&env);
        let price = fresh_price(&env, &config, &ticker)?;
        let mut holdings = holdings(&env, &worker);
        let mut holding = holdings.get(ticker.clone()).unwrap_or_default();
        if shares > holding.shares {
            return Err(Error::NotEnoughShares);
        }
        let amount = shares * price / SHARE_UNIT;
        if amount == 0 {
            return Err(Error::InvalidAmount);
        }
        holding.paid -= holding.paid * shares / holding.shares;
        holding.shares -= shares;
        if holding.shares == 0 {
            holdings.remove(ticker.clone());
        } else {
            holdings.set(ticker.clone(), holding);
        }
        save(&env, &DataKey::Holdings(worker.clone()), &holdings);
        token::Client::new(&env, &config.token).transfer_from(
            &env.current_contract_address(),
            &config.broker,
            &worker,
            &amount,
        );
        Sold {
            worker,
            ticker,
            shares,
            amount,
        }
        .publish(&env);
        Ok(amount)
    }

    // ---- Agents ----

    /// Buys one share for everyone in `parts`, all or nothing. Every agent
    /// signs the same deal and the same list, so each knows who else is in.
    /// Returns the millionths of a share that were bought.
    pub fn buy(env: Env, deal: Deal, parts: Vec<Part>) -> Result<i128, Error> {
        let config = config(&env);
        let bought = DataKey::Bought(deal.meeting.clone());
        if env.storage().persistent().has(&bought) {
            return Err(Error::AlreadyBought);
        }
        let price = fresh_price(&env, &config, &deal.ticker)?;
        if price > deal.max_price {
            return Err(Error::PriceTooHigh);
        }

        let mut total = 0;
        let mut total_shares = 0;
        for Part { worker, amount } in parts.iter() {
            pay(&env, &config, &worker, amount)?;
            let shares = amount * SHARE_UNIT / price;
            if shares == 0 {
                return Err(Error::TooFewShares);
            }
            let mut holdings = holdings(&env, &worker);
            let mut holding = holdings.get(deal.ticker.clone()).unwrap_or_default();
            holding.shares += shares;
            holding.paid += amount;
            holdings.set(deal.ticker.clone(), holding);
            save(&env, &DataKey::Holdings(worker.clone()), &holdings);
            total += amount;
            total_shares += shares;
            Bought {
                meeting: deal.meeting.clone(),
                ticker: deal.ticker.clone(),
                worker,
                amount,
                shares,
            }
            .publish(&env);
        }
        if total < config.min_order {
            return Err(Error::BelowMinimum);
        }
        save(&env, &bought, &deal.minutes);
        Agreed {
            meeting: deal.meeting,
            ticker: deal.ticker,
            minutes: deal.minutes,
            workers: parts.len(),
            total,
            price,
        }
        .publish(&env);
        Ok(total_shares)
    }

    // ---- Broker ----

    pub fn set_price(env: Env, ticker: Symbol, price: i128) -> Result<(), Error> {
        config(&env).broker.require_auth();
        // Keeps `shares * price` far away from overflow.
        if !(1..=i64::MAX as i128).contains(&price) {
            return Err(Error::InvalidAmount);
        }
        let quote = Quote {
            price,
            updated_at: env.ledger().timestamp(),
        };
        save(&env, &DataKey::Quote(ticker), &quote);
        Ok(())
    }

    // ---- Anyone ----

    pub fn get_config(env: Env) -> Config {
        config(&env)
    }

    pub fn get_limits(env: Env, worker: Address) -> Option<Limits> {
        load(&env, &DataKey::Limits(worker))
    }

    /// What the worker's agent can still spend today.
    pub fn left_today(env: Env, worker: Address) -> i128 {
        let Some(limits) = load::<Limits>(&env, &DataKey::Limits(worker.clone())) else {
            return 0;
        };
        let balance = token::Client::new(&env, &config(&env).token).balance(&worker);
        (limits.daily_max - spent_today(&env, &worker))
            .min(balance - limits.keep)
            .max(0)
    }

    pub fn get_quote(env: Env, ticker: Symbol) -> Option<Quote> {
        load(&env, &DataKey::Quote(ticker))
    }

    pub fn get_holdings(env: Env, worker: Address) -> Map<Symbol, Holding> {
        holdings(&env, &worker)
    }

    /// The fingerprint of what was said at a meeting, if it bought anything.
    pub fn get_minutes(env: Env, meeting: BytesN<32>) -> Option<BytesN<32>> {
        load(&env, &DataKey::Bought(meeting))
    }
}

/// Moves one worker's dollars to the broker, if their agent signed and their
/// limits allow it.
fn pay(env: &Env, config: &Config, worker: &Address, amount: i128) -> Result<(), Error> {
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    let limits: Limits = load(env, &DataKey::Limits(worker.clone())).ok_or(Error::NoLimits)?;
    limits.agent.require_auth();

    let spent = spent_today(env, worker) + amount;
    if spent > limits.daily_max {
        return Err(Error::OverDailyMax);
    }
    let token = token::Client::new(env, &config.token);
    if token.balance(worker) - amount < limits.keep {
        return Err(Error::BelowKeep);
    }
    let spent = Spent {
        day: today(env),
        amount: spent,
    };
    save(env, &DataKey::Spent(worker.clone()), &spent);
    token.transfer_from(
        &env.current_contract_address(),
        worker,
        &config.broker,
        &amount,
    );
    Ok(())
}

fn today(env: &Env) -> u64 {
    env.ledger().timestamp() / DAY_IN_SECONDS
}

fn spent_today(env: &Env, worker: &Address) -> i128 {
    let spent: Spent = load(env, &DataKey::Spent(worker.clone())).unwrap_or_default();
    if spent.day == today(env) {
        spent.amount
    } else {
        0
    }
}

fn fresh_price(env: &Env, config: &Config, ticker: &Symbol) -> Result<i128, Error> {
    let quote: Quote = load(env, &DataKey::Quote(ticker.clone())).ok_or(Error::NotListed)?;
    if env.ledger().timestamp() - quote.updated_at > config.max_price_age {
        return Err(Error::StalePrice);
    }
    Ok(quote.price)
}

fn holdings(env: &Env, worker: &Address) -> Map<Symbol, Holding> {
    load(env, &DataKey::Holdings(worker.clone())).unwrap_or(Map::new(env))
}

fn config(env: &Env) -> Config {
    let store = env.storage().instance();
    store.extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    store.get(&DataKey::Config).unwrap()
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
