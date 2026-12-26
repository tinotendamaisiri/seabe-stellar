#![no_std]
//! The deposit address of one Seabe plan.
//!
//! A bridge or an exchange can only send money to an address; it can't say
//! which plan the money is for. So every plan has its own address, and this is
//! the contract that lives there. Whatever it receives, it can only hand to the
//! Seabe contract that deployed it.
//!
//! It is also where the family's payment channels lead. A channel pays only its
//! recipient, so one that names this address can only ever fill this plan.

use soroban_sdk::{
    contract, contractclient, contractimpl, contracttype, token, Address, BytesN, Env,
};

/// Stellar's one-way payment channel:
/// https://github.com/stellar-experimental/one-way-channel
#[contractclient(name = "ChannelClient")]
pub trait ChannelInterface {
    fn settle(env: Env, amount: i128, sig: BytesN<64>);
}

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

    /// Collects what the holder of a channel's key has signed for so far. Safe
    /// for anyone to call: the signature sets the amount, and it lands here.
    pub fn settle(env: Env, channel: Address, amount: i128, sig: BytesN<64>) {
        ChannelClient::new(&env, &channel).settle(&amount, &sig);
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
