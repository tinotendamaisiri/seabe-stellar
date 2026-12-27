#![no_std]
//! A locker for sealed notes: what Seabe has to remember between two evenings,
//! such as who works where and what was said at a meeting.
//!
//! It knows nothing about tips or shares and never holds money. Notes are
//! encrypted before they get here, so the locker sees only keys and bytes.

use soroban_sdk::{contract, contractimpl, contracttype, Address, Bytes, BytesN, Env, Vec};

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Note {
    pub key: BytesN<32>,
    pub sealed: Bytes,
}

#[contracttype]
enum DataKey {
    Keeper,
    Note(BytesN<32>),
    List(BytesN<32>),
}

#[contract]
pub struct Locker;

#[contractimpl]
impl Locker {
    pub fn __constructor(env: Env, keeper: Address) {
        env.storage().instance().set(&DataKey::Keeper, &keeper);
    }

    /// Replaces every note in `put` and adds every note in `add` to the end of
    /// the list with its key, all or nothing. Lists exist so that two phones
    /// joining at the same moment can't erase each other.
    pub fn save(env: Env, put: Vec<Note>, add: Vec<Note>) {
        let store = env.storage().instance();
        store.extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        let keeper: Address = store.get(&DataKey::Keeper).unwrap();
        keeper.require_auth();

        let store = env.storage().persistent();
        for Note { key, sealed } in put {
            let key = DataKey::Note(key);
            store.set(&key, &sealed);
            store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        }
        for Note { key, sealed } in add {
            let key = DataKey::List(key);
            let mut list: Vec<Bytes> = store.get(&key).unwrap_or(Vec::new(&env));
            list.push_back(sealed);
            store.set(&key, &list);
            store.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        }
    }

    /// The notes under these keys, in the same order.
    pub fn read(env: Env, keys: Vec<BytesN<32>>) -> Vec<Option<Bytes>> {
        let store = env.storage().persistent();
        let mut notes = Vec::new(&env);
        for key in keys {
            notes.push_back(store.get(&DataKey::Note(key)));
        }
        notes
    }

    pub fn list(env: Env, key: BytesN<32>) -> Vec<Bytes> {
        env.storage()
            .persistent()
            .get(&DataKey::List(key))
            .unwrap_or(Vec::new(&env))
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{testutils::Address as _, vec};

    #[test]
    fn notes_are_replaced_and_lists_grow() {
        let env = Env::default();
        env.mock_all_auths();
        let id = env.register(Locker, (Address::generate(&env),));
        let locker = LockerClient::new(&env, &id);
        let key = BytesN::from_array(&env, &[1; 32]);
        let note = |byte| Note {
            key: key.clone(),
            sealed: Bytes::from_array(&env, &[byte]),
        };

        locker.save(&vec![&env, note(1)], &vec![&env, note(2)]);
        locker.save(&vec![&env, note(3)], &vec![&env, note(4)]);

        let missing = BytesN::from_array(&env, &[9; 32]);
        assert_eq!(
            locker.read(&vec![&env, key.clone(), missing.clone()]),
            vec![&env, Some(note(3).sealed), None]
        );
        assert_eq!(
            locker.list(&key),
            vec![&env, note(2).sealed, note(4).sealed]
        );
        assert!(locker.list(&missing).is_empty());
    }

    #[test]
    #[should_panic(expected = "Auth")]
    fn only_the_keeper_can_write() {
        let env = Env::default();
        let id = env.register(Locker, (Address::generate(&env),));
        LockerClient::new(&env, &id).save(&vec![&env], &vec![&env]);
    }
}
