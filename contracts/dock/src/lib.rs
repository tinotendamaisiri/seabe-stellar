#![no_std]
//! Where dollars land that LayerZero and Axelar bring to Stellar.
//!
//! On the other chain a lane locks the dollars and sends a message with an
//! amount and an account. This contract holds the same dollars here, and pays
//! that amount out to that account, once for each message. It believes only
//! LayerZero's endpoint and Axelar's gateway, and only messages from our lanes.

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token,
    Address, Bytes, BytesN, Env, String,
};

/// Dollars have 6 decimals on the other chains and 7 here.
const UNITS: i128 = 10;
/// Eight bytes for the amount, and then the account as text, such as "GABC…".
const AMOUNT_BYTES: u32 = 8;
const ACCOUNT_BYTES: u32 = 56;

const TTL_THRESHOLD: u32 = 30 * 17_280;
const TTL_EXTEND_TO: u32 = 90 * 17_280;

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// The message doesn't come from one of our lanes.
    UnknownLane = 1,
    /// Axelar's gateway has not approved this message.
    NotApproved = 2,
    /// The message isn't an amount and an account.
    BadMessage = 3,
}

/// Where a LayerZero message comes from. The names are LayerZero's own.
#[contracttype]
#[derive(Clone)]
pub struct Origin {
    pub src_eid: u32,
    pub sender: BytesN<32>,
    pub nonce: u64,
}

#[contractclient(name = "EndpointClient")]
pub trait Endpoint {
    fn clear(env: Env, caller: Address, origin: Origin, receiver: Address, guid: BytesN<32>, message: Bytes);
}

#[contractclient(name = "GatewayClient")]
pub trait Gateway {
    fn validate_message(
        env: Env,
        caller: Address,
        source_chain: String,
        message_id: String,
        source_address: String,
        payload_hash: BytesN<32>,
    ) -> bool;
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    /// Can name the lanes, and nothing else.
    pub owner: Address,
    pub token: Address,
    pub endpoint: Address,
    pub gateway: Address,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Config,
    /// Our lane on a chain, by LayerZero's number for the chain.
    LayerZero(u32),
    /// Our lane on a chain, by Axelar's name for the chain.
    Axelar(String),
}

#[contractevent]
pub struct Landed {
    #[topic]
    pub account: Address,
    pub amount: i128,
}

#[contract]
pub struct Dock;

#[contractimpl]
impl Dock {
    pub fn __constructor(env: Env, config: Config) {
        env.storage().instance().set(&DataKey::Config, &config);
    }

    pub fn set_layerzero(env: Env, chain: u32, lane: BytesN<32>) {
        config(&env).owner.require_auth();
        env.storage().instance().set(&DataKey::LayerZero(chain), &lane);
    }

    pub fn set_axelar(env: Env, chain: String, lane: String) {
        config(&env).owner.require_auth();
        env.storage().instance().set(&DataKey::Axelar(chain), &lane);
    }

    // ---- LayerZero calls these ----

    pub fn allow_initialize_path(env: Env, origin: Origin) -> bool {
        is_ours(&env, &origin)
    }

    /// Zero means that messages can land in any order.
    pub fn next_nonce(_env: Env, _src_eid: u32, _sender: BytesN<32>) -> u64 {
        0
    }

    /// The endpoint fails `clear` for a message it hasn't verified, or that landed before.
    pub fn lz_receive(
        env: Env,
        executor: Address,
        origin: Origin,
        guid: BytesN<32>,
        message: Bytes,
        _extra_data: Bytes,
        _value: i128,
    ) -> Result<(), Error> {
        executor.require_auth();
        if !is_ours(&env, &origin) {
            return Err(Error::UnknownLane);
        }
        let here = env.current_contract_address();
        EndpointClient::new(&env, &config(&env).endpoint).clear(&here, &origin, &here, &guid, &message);
        pay_out(&env, &message)
    }

    // ---- Axelar calls these ----

    pub fn gateway(env: Env) -> Address {
        config(&env).gateway
    }

    /// The gateway approves each message for one use.
    pub fn execute(
        env: Env,
        source_chain: String,
        message_id: String,
        source_address: String,
        payload: Bytes,
    ) -> Result<(), Error> {
        let lane: Option<String> = env.storage().instance().get(&DataKey::Axelar(source_chain.clone()));
        if lane != Some(source_address.clone()) {
            return Err(Error::UnknownLane);
        }
        let is_approved = GatewayClient::new(&env, &config(&env).gateway).validate_message(
            &env.current_contract_address(),
            &source_chain,
            &message_id,
            &source_address,
            &env.crypto().keccak256(&payload).into(),
        );
        if !is_approved {
            return Err(Error::NotApproved);
        }
        pay_out(&env, &payload)
    }

    pub fn get_config(env: Env) -> Config {
        config(&env)
    }
}

fn config(env: &Env) -> Config {
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage().instance().get(&DataKey::Config).unwrap()
}

fn is_ours(env: &Env, origin: &Origin) -> bool {
    let lane: Option<BytesN<32>> = env.storage().instance().get(&DataKey::LayerZero(origin.src_eid));
    lane == Some(origin.sender.clone())
}

fn pay_out(env: &Env, message: &Bytes) -> Result<(), Error> {
    if message.len() != AMOUNT_BYTES + ACCOUNT_BYTES {
        return Err(Error::BadMessage);
    }
    let mut amount = [0u8; AMOUNT_BYTES as usize];
    message.slice(..AMOUNT_BYTES).copy_into_slice(&mut amount);
    let amount = i128::from(u64::from_be_bytes(amount)) * UNITS;
    let account = Address::from_string_bytes(&message.slice(AMOUNT_BYTES..));
    token::Client::new(env, &config(env).token).transfer(&env.current_contract_address(), &account, &amount);
    Landed { account, amount }.publish(env);
    Ok(())
}

#[cfg(test)]
mod test;
