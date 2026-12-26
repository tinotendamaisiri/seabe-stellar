#![no_std]
//! The deposit address of one Seabe plan.
//!
//! A bridge or an exchange can only send money to an address; it can't say
//! which plan the money is for. So every plan has its own address, and this is
//! the contract that lives there. It can do one thing: hand everything it holds
//! to the Seabe contract that deployed it.

use soroban_sdk::{contract, contractimpl, contracttype, token, Address, Env};

#[contracttype]
enum DataKey {
    Owner,
}

#[contract]
pub struct Inbox;

#[contractimpl]
impl Inbox {
    pub fn __constructor(env: Env, owner: Address) {
        env.storage().instance().set(&DataKey::Owner, &owner);
    }

    /// Sends the whole balance of `token` to the owner and returns the amount.
    /// Only the owner may call this, so it always knows which plan to credit.
    pub fn sweep(env: Env, token: Address) -> i128 {
        let owner: Address = env.storage().instance().get(&DataKey::Owner).unwrap();
        owner.require_auth();
        let here = env.current_contract_address();
        let token = token::Client::new(&env, &token);
        let amount = token.balance(&here);
        if amount > 0 {
            token.transfer(&here, &owner, &amount);
        }
        amount
    }
}
