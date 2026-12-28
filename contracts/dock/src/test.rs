use super::*;
use soroban_sdk::{testutils::Address as _, token::StellarAssetClient, IntoVal};

/// Stands in for LayerZero's endpoint: every message can be cleared.
#[contract]
struct AnyEndpoint;
#[contractimpl]
impl AnyEndpoint {
    pub fn clear(_env: Env, _caller: Address, _origin: Origin, _receiver: Address, _guid: BytesN<32>, _message: Bytes) {}
}

/// Stands in for Axelar's gateway: approves only the message "good".
#[contract]
struct PickyGateway;
#[contractimpl]
impl PickyGateway {
    pub fn validate_message(
        env: Env,
        _caller: Address,
        _source_chain: String,
        message_id: String,
        _source_address: String,
        _payload_hash: BytesN<32>,
    ) -> bool {
        message_id == String::from_str(&env, "good")
    }
}

struct Setup {
    env: Env,
    dock: DockClient<'static>,
    token: token::Client<'static>,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    let owner = Address::generate(&env);
    let token = env.register_stellar_asset_contract_v2(owner.clone()).address();
    let config = Config {
        owner,
        token: token.clone(),
        endpoint: env.register(AnyEndpoint, ()),
        gateway: env.register(PickyGateway, ()),
    };
    let dock = DockClient::new(&env, &env.register(Dock, (config,)));
    StellarAssetClient::new(&env, &token).mint(&dock.address, &10_000_000);
    let token = token::Client::new(&env, &token);
    dock.set_layerzero(&40161, &BytesN::from_array(&env, &[7; 32]));
    dock.set_axelar(&"ethereum-sepolia".into_val(&env), &"0xlane".into_val(&env));
    Setup { env, dock, token }
}

/// 750_000 millionths of a dollar for the worker.
fn message(env: &Env, worker: &Address) -> Bytes {
    let mut message = Bytes::from_slice(env, &750_000u64.to_be_bytes());
    message.append(&worker.to_string().to_bytes());
    message
}

fn from(env: &Env, lane: u8) -> Origin {
    Origin { src_eid: 40161, sender: BytesN::from_array(env, &[lane; 32]), nonce: 1 }
}

#[test]
fn a_layerzero_message_from_our_lane_pays_the_worker() {
    let Setup { env, dock, token } = setup();
    let worker = Address::generate(&env);
    let (executor, guid) = (Address::generate(&env), BytesN::from_array(&env, &[1; 32]));
    let nothing = Bytes::new(&env);
    assert!(dock.allow_initialize_path(&from(&env, 7)));
    dock.lz_receive(&executor, &from(&env, 7), &guid, &message(&env, &worker), &nothing, &0);
    assert_eq!(token.balance(&worker), 7_500_000);

    let other = dock.try_lz_receive(&executor, &from(&env, 8), &guid, &message(&env, &worker), &nothing, &0);
    assert_eq!(other, Err(Ok(Error::UnknownLane)));
}

#[test]
fn an_axelar_message_needs_our_lane_and_the_gateway() {
    let Setup { env, dock, token } = setup();
    let worker = Address::generate(&env);
    let text = |t: &str| String::from_str(&env, t);
    let land = |id: &str, lane: &str| dock.try_execute(&text("ethereum-sepolia"), &text(id), &text(lane), &message(&env, &worker));
    assert_eq!(land("good", "0xother"), Err(Ok(Error::UnknownLane)));
    assert_eq!(land("bad", "0xlane"), Err(Ok(Error::NotApproved)));
    assert_eq!(token.balance(&worker), 0);
    assert_eq!(land("good", "0xlane"), Ok(Ok(())));
    assert_eq!(token.balance(&worker), 7_500_000);
}
