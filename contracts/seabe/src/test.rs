extern crate std;

use super::*;
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec, IntoVal,
};

const START: u64 = 1_800_000_000;
const USD: i128 = 10_000_000;
const UNTIL: u32 = 100_000;
const KO: Symbol = symbol_short!("KO");

struct Setup {
    env: Env,
    app: SeabeClient<'static>,
    usd: TokenClient<'static>,
    broker: Address,
}

/// A broker who sells KO at $80 and takes orders of $5 or more.
fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let broker = Address::generate(&env);
    let config = Config {
        token: asset.address(),
        broker: broker.clone(),
        min_order: 5 * USD,
        max_price_age: 3_600,
    };
    let app = SeabeClient::new(&env, &env.register(Seabe, (config,)));
    let usd = TokenClient::new(&env, &asset.address());
    StellarAssetClient::new(&env, &asset.address()).mint(&broker, &(1_000 * USD));
    usd.approve(&broker, &app.address, &(1_000 * USD), &UNTIL);
    app.set_price(&KO, &(80 * USD));
    Setup {
        env,
        app,
        usd,
        broker,
    }
}

impl Setup {
    /// Someone with $10 in tips whose agent may spend $4 a day.
    fn worker(&self) -> Address {
        self.worker_with(10 * USD, 4 * USD, 0)
    }

    fn worker_with(&self, tips: i128, daily_max: i128, keep: i128) -> Address {
        let worker = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.usd.address).mint(&worker, &tips);
        self.limit(&worker, daily_max, keep);
        worker
    }

    fn limit(&self, worker: &Address, daily_max: i128, keep: i128) {
        let limits = Limits {
            agent: Address::generate(&self.env),
            daily_max,
            keep,
        };
        let person = Person {
            worker: worker.clone(),
            limits,
        };
        self.app.set_limits(&vec![&self.env, person], &UNTIL);
    }

    fn deal(&self, meeting: u8) -> Deal {
        Deal {
            meeting: BytesN::from_array(&self.env, &[meeting; 32]),
            minutes: BytesN::from_array(&self.env, &[7; 32]),
            ticker: KO,
            max_price: 81 * USD,
        }
    }

    fn parts(&self, parts: &[(&Address, i128)]) -> Vec<Part> {
        let mut list = Vec::new(&self.env);
        for (worker, amount) in parts {
            list.push_back(Part {
                worker: (*worker).clone(),
                amount: *amount,
            });
        }
        list
    }

    fn refusal(&self, deal: &Deal, parts: &[(&Address, i128)]) -> Error {
        self.app
            .try_buy(deal, &self.parts(parts))
            .unwrap_err()
            .unwrap()
    }

    fn shares(&self, worker: &Address) -> i128 {
        self.app
            .get_holdings(worker)
            .get(KO)
            .map_or(0, |h| h.shares)
    }
}

#[test]
fn everyone_owns_what_their_own_money_bought() {
    let s = setup();
    let (ana, ben) = (s.worker(), s.worker());
    let deal = s.deal(1);
    let bought = s
        .app
        .buy(&deal, &s.parts(&[(&ana, 4 * USD), (&ben, 2 * USD)]));

    assert_eq!(s.shares(&ana), 50_000); // $4 at $80
    assert_eq!(s.shares(&ben), 25_000);
    assert_eq!(bought, 75_000);
    assert_eq!(s.app.get_holdings(&ana).get(KO).unwrap().paid, 4 * USD);
    assert_eq!(s.usd.balance(&ana), 6 * USD);
    assert_eq!(s.usd.balance(&ben), 8 * USD);
    assert_eq!(s.usd.balance(&s.broker), 1_006 * USD);
    assert_eq!(s.usd.balance(&s.app.address), 0);
    assert_eq!(s.app.get_minutes(&deal.meeting), Some(deal.minutes));
}

#[test]
fn small_tips_only_buy_together() {
    let s = setup();
    let (ana, ben) = (s.worker(), s.worker());
    assert_eq!(
        s.refusal(&s.deal(1), &[(&ana, 4 * USD)]),
        Error::BelowMinimum
    );
    assert_eq!(s.refusal(&s.deal(1), &[]), Error::BelowMinimum);
    assert_eq!(s.usd.balance(&ana), 10 * USD);
    s.app
        .buy(&s.deal(1), &s.parts(&[(&ana, 4 * USD), (&ben, USD)]));
}

/// The rule everything stands on: whoever disagrees is not in it.
#[test]
fn nobody_pays_without_their_own_agent() {
    let s = setup();
    let (ana, ben) = (s.worker(), s.worker());
    let (deal, parts) = (s.deal(1), s.parts(&[(&ana, 4 * USD), (&ben, 2 * USD)]));
    let agent = |worker| s.app.get_limits(worker).unwrap().agent;
    let invoke = MockAuthInvoke {
        contract: &s.app.address,
        fn_name: "buy",
        args: (deal.clone(), parts.clone()).into_val(&s.env),
        sub_invokes: &[],
    };
    let (anas, bens) = (agent(&ana), agent(&ben));
    let signed = |address| MockAuth {
        address,
        invoke: &invoke,
    };

    // Ben's agent didn't sign, and neither Ben nor Ana's agent can stand in.
    s.env.mock_auths(&[signed(&anas), signed(&ben)]);
    assert!(s.app.try_buy(&deal, &parts).is_err());
    assert_eq!(s.usd.balance(&ana), 10 * USD);

    s.env.mock_auths(&[signed(&anas), signed(&bens)]);
    s.app.buy(&deal, &parts);
}

/// An agent that signed one deal has not signed a different one.
#[test]
fn a_signed_deal_cannot_be_changed() {
    let s = setup();
    let (ana, ben) = (s.worker(), s.worker());
    let signed = s.parts(&[(&ana, 3 * USD), (&ben, 2 * USD)]);
    let changed = s.parts(&[(&ana, 4 * USD), (&ben, 2 * USD)]);
    let deal = s.deal(1);
    let invoke = MockAuthInvoke {
        contract: &s.app.address,
        fn_name: "buy",
        args: (deal.clone(), signed).into_val(&s.env),
        sub_invokes: &[],
    };
    let agents = [&ana, &ben].map(|w| s.app.get_limits(w).unwrap().agent);
    s.env.mock_auths(&agents.each_ref().map(|address| MockAuth {
        address,
        invoke: &invoke,
    }));
    assert!(s.app.try_buy(&deal, &changed).is_err());
}

#[test]
fn the_daily_maximum_holds_across_meetings_and_comes_back() {
    let s = setup();
    let (ana, ben) = (s.worker(), s.worker());
    assert_eq!(
        s.refusal(&s.deal(1), &[(&ana, 4 * USD + 1), (&ben, USD)]),
        Error::OverDailyMax
    );
    s.app
        .buy(&s.deal(1), &s.parts(&[(&ana, 3 * USD), (&ben, 2 * USD)]));
    assert_eq!(s.app.left_today(&ana), USD);
    assert_eq!(
        s.refusal(&s.deal(2), &[(&ana, 2 * USD), (&ben, 2 * USD)]),
        Error::OverDailyMax
    );

    s.env.ledger().set_timestamp(START + DAY_IN_SECONDS);
    s.app.set_price(&KO, &(80 * USD));
    assert_eq!(s.app.left_today(&ana), 4 * USD);
    s.app
        .buy(&s.deal(2), &s.parts(&[(&ana, 4 * USD), (&ben, USD)]));
}

#[test]
fn listing_someone_twice_does_not_get_around_their_maximum() {
    let s = setup();
    let ana = s.worker();
    let twice = s.parts(&[(&ana, 3 * USD), (&ana, 3 * USD)]);
    assert!(s.app.try_buy(&s.deal(1), &twice).is_err());
    assert_eq!(s.usd.balance(&ana), 10 * USD);
}

#[test]
fn what_a_worker_wants_to_keep_stays() {
    let s = setup();
    let ana = s.worker_with(6 * USD, 5 * USD, 3 * USD);
    let ben = s.worker();
    assert_eq!(s.app.left_today(&ana), 3 * USD);
    assert_eq!(
        s.refusal(&s.deal(1), &[(&ana, 3 * USD + 1), (&ben, 4 * USD)]),
        Error::BelowKeep
    );
    s.app
        .buy(&s.deal(1), &s.parts(&[(&ana, 3 * USD), (&ben, 4 * USD)]));
    assert_eq!(s.app.left_today(&ana), 0);
}

#[test]
fn a_worker_can_stop_their_agent() {
    let s = setup();
    let (ana, ben) = (s.worker(), s.worker());
    s.limit(&ana, 0, 0);
    assert_eq!(s.app.left_today(&ana), 0);
    assert_eq!(
        s.refusal(&s.deal(1), &[(&ana, USD), (&ben, 4 * USD)]),
        Error::OverDailyMax
    );
}

#[test]
fn only_the_worker_sets_their_limits() {
    let s = setup();
    let ana = s.worker();
    s.env.set_auths(&[]);
    let person = Person {
        worker: ana.clone(),
        limits: Limits {
            agent: Address::generate(&s.env),
            daily_max: 100 * USD,
            keep: 0,
        },
    };
    assert!(s.app.try_set_limits(&vec![&s.env, person], &UNTIL).is_err());
}

#[test]
fn limits_must_make_sense() {
    let s = setup();
    for (daily_max, keep) in [(-1, 0), (0, -1), (i128::MAX, 0)] {
        let person = Person {
            worker: Address::generate(&s.env),
            limits: Limits {
                agent: Address::generate(&s.env),
                daily_max,
                keep,
            },
        };
        let refused = s.app.try_set_limits(&vec![&s.env, person], &UNTIL);
        assert_eq!(refused, Err(Ok(Error::InvalidAmount)));
    }
}

#[test]
fn strangers_cannot_be_charged() {
    let s = setup();
    let ana = s.worker();
    let stranger = Address::generate(&s.env);
    assert_eq!(
        s.refusal(&s.deal(1), &[(&ana, 4 * USD), (&stranger, USD)]),
        Error::NoLimits
    );
    for amount in [0, -USD] {
        assert_eq!(
            s.refusal(&s.deal(1), &[(&ana, amount)]),
            Error::InvalidAmount
        );
    }
}

#[test]
fn the_price_must_be_there_and_fresh_and_as_agreed() {
    let s = setup();
    let (ana, ben) = (s.worker(), s.worker());
    let parts = [(&ana, 4 * USD), (&ben, 4 * USD)];
    let unknown = Deal {
        ticker: symbol_short!("NOPE"),
        ..s.deal(1)
    };
    assert_eq!(s.refusal(&unknown, &parts), Error::NotListed);

    s.app.set_price(&KO, &(82 * USD));
    assert_eq!(s.refusal(&s.deal(1), &parts), Error::PriceTooHigh);

    s.app.set_price(&KO, &(80 * USD));
    s.env.ledger().set_timestamp(START + 3_601);
    assert_eq!(s.refusal(&s.deal(1), &parts), Error::StalePrice);
}

#[test]
fn an_amount_that_buys_nothing_is_refused() {
    let s = setup();
    let (ana, ben) = (s.worker_with(10 * USD, 10 * USD, 0), s.worker());
    assert_eq!(
        s.refusal(&s.deal(1), &[(&ana, 6 * USD), (&ben, 79)]),
        Error::TooFewShares
    );
}

#[test]
fn a_meeting_buys_once() {
    let s = setup();
    let (ana, ben) = (s.worker(), s.worker());
    let parts = [(&ana, 2 * USD), (&ben, 3 * USD)];
    s.app.buy(&s.deal(1), &s.parts(&parts));
    assert_eq!(s.refusal(&s.deal(1), &parts), Error::AlreadyBought);
}

#[test]
fn a_worker_sells_at_the_new_price() {
    let s = setup();
    let (ana, ben) = (s.worker(), s.worker());
    s.app
        .buy(&s.deal(1), &s.parts(&[(&ana, 4 * USD), (&ben, USD)]));
    s.app.set_price(&KO, &(100 * USD));

    assert_eq!(s.app.sell(&ana, &KO, &20_000), 2 * USD);
    let left = s.app.get_holdings(&ana).get(KO).unwrap();
    assert_eq!((left.shares, left.paid), (30_000, 24 * USD / 10));
    assert_eq!(s.usd.balance(&ana), 8 * USD);

    let too_many = s.app.try_sell(&ana, &KO, &30_001);
    assert_eq!(too_many, Err(Ok(Error::NotEnoughShares)));
    s.app.sell(&ana, &KO, &30_000);
    assert!(s.app.get_holdings(&ana).is_empty());
}

#[test]
fn an_agent_cannot_sell() {
    let s = setup();
    let (ana, ben) = (s.worker(), s.worker());
    s.app
        .buy(&s.deal(1), &s.parts(&[(&ana, 4 * USD), (&ben, USD)]));
    let agent = s.app.get_limits(&ana).unwrap().agent;
    s.env.mock_auths(&[MockAuth {
        address: &agent,
        invoke: &MockAuthInvoke {
            contract: &s.app.address,
            fn_name: "sell",
            args: (ana.clone(), KO, 10_000i128).into_val(&s.env),
            sub_invokes: &[],
        },
    }]);
    assert!(s.app.try_sell(&ana, &KO, &10_000).is_err());
}

#[test]
fn only_the_broker_sets_prices() {
    let s = setup();
    s.env.set_auths(&[]);
    assert!(s.app.try_set_price(&KO, &USD).is_err());
}
