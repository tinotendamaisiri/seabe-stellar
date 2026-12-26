use super::*;
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec, IntoVal,
};

const START: u64 = 1_000_000;
/// Test dollars have 7 decimals, like USDC on Stellar.
const USD: i128 = 10_000_000;
const SIM: Symbol = symbol_short!("SIM");

/// Built first by `stellar contract build`.
const INBOX: &[u8] = include_bytes!("../../../target/wasm32v1-none/release/inbox.wasm");

struct Setup {
    env: Env,
    sponsor: Address,
    member: Address,
    agent: Address,
    broker: Address,
    usd: TokenClient<'static>,
    app: SeabeClient<'static>,
}

/// A sponsor with $100, and a broker holding 100 Simbisa shares at $0.55.
fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    let sponsor = Address::generate(&env);
    let agent = Address::generate(&env);
    let broker = Address::generate(&env);
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    StellarAssetClient::new(&env, &asset.address()).mint(&sponsor, &(100 * USD));
    let config = Config {
        agent: agent.clone(),
        broker: broker.clone(),
        tokens: vec![&env, asset.address()],
        inbox_wasm: env.deployer().upload_contract_wasm(INBOX),
        max_price_age: 86_400,
    };
    let id = env.register(Seabe, (config,));
    let s = Setup {
        member: Address::generate(&env),
        usd: TokenClient::new(&env, &asset.address()),
        app: SeabeClient::new(&env, &id),
        env,
        sponsor,
        agent,
        broker,
    };
    s.app
        .report_holdings(&SIM, &(55 * USD / 100), &(100 * SHARE_UNIT));
    s
}

/// Match 2% of purchases up to $50, at most $5 a period.
fn rule() -> Rule {
    Rule {
        match_bps: 200,
        period_cap: 5 * USD,
        max_purchase: 50 * USD,
    }
}

impl Setup {
    fn hash(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }
    fn plan(&self, rule: Rule) -> u32 {
        self.app.create_plan(
            &self.sponsor,
            &self.member,
            &self.usd.address,
            &rule,
            &(20 * USD),
        )
    }
    fn buy(&self, id: u32, receipt: u8, purchase: i128) -> Result<Investment, Error> {
        match self.app.try_invest(
            &id,
            &self.hash(receipt),
            &purchase,
            &SIM,
            &self.hash(200),
            &1,
        ) {
            Ok(ok) => Ok(ok.unwrap()),
            Err(err) => Err(err.unwrap()),
        }
    }
    /// Nothing moved: the plan still holds its deposit and no shares exist.
    fn assert_untouched(&self, id: u32) {
        assert_eq!(self.app.get_plan(&id).balance, 20 * USD);
        assert_eq!(self.usd.balance(&self.broker), 0);
        assert_eq!(self.app.get_holding(&self.member, &SIM), 0);
        assert_eq!(self.app.get_listing(&SIM).issued, 0);
    }
}

#[test]
fn a_purchase_becomes_shares() {
    let s = setup();
    let id = s.plan(rule());
    let got = s.buy(id, 1, 5 * USD).unwrap();
    // 2% of $5 is 10 cents, which buys 0.181818 of a $0.55 share.
    assert_eq!(
        got,
        Investment {
            amount: USD / 10,
            shares: 181_818
        }
    );
    assert_eq!(s.app.get_holding(&s.member, &SIM), 181_818);
    assert_eq!(s.app.get_listing(&SIM).issued, 181_818);
    assert_eq!(s.usd.balance(&s.broker), USD / 10);
    assert_eq!(s.usd.balance(&s.app.address), 20 * USD - USD / 10);
    let plan = s.app.get_plan(&id);
    assert_eq!((plan.balance, plan.spent), (20 * USD - USD / 10, USD / 10));
}

#[test]
fn the_same_payment_counts_once_even_across_plans() {
    let s = setup();
    let first = s.plan(rule());
    let second = s.plan(rule());
    s.buy(first, 1, 5 * USD).unwrap();
    assert!(s.app.is_receipt_used(&s.hash(1)));
    assert_eq!(s.buy(first, 1, 5 * USD), Err(Error::ReceiptUsed));
    assert_eq!(s.buy(second, 1, 5 * USD), Err(Error::ReceiptUsed));
    assert_eq!(s.usd.balance(&s.broker), USD / 10);
}

#[test]
fn an_absurd_purchase_is_refused() {
    let s = setup();
    let id = s.plan(rule());
    assert_eq!(s.buy(id, 1, 1_000_000 * USD), Err(Error::PurchaseTooLarge));
    assert_eq!(s.buy(id, 1, i128::MAX), Err(Error::PurchaseTooLarge));
    assert_eq!(s.buy(id, 1, 0), Err(Error::InvalidAmount));
    assert_eq!(s.buy(id, 1, -5 * USD), Err(Error::InvalidAmount));
    s.assert_untouched(id);
}

#[test]
fn the_cap_trims_the_last_match_then_stops_until_the_next_period() {
    let s = setup();
    let mut generous = rule();
    generous.match_bps = 700;
    let id = s.plan(generous);
    // 7% of $50 is $3.50, so the second match only gets the last $1.50.
    assert_eq!(s.buy(id, 1, 50 * USD).unwrap().amount, 35 * USD / 10);
    assert_eq!(s.buy(id, 2, 50 * USD).unwrap().amount, 15 * USD / 10);
    assert_eq!(s.buy(id, 3, 50 * USD), Err(Error::CapReached));

    s.env.ledger().set_timestamp(START + PERIOD_SECONDS - 1);
    assert_eq!(s.buy(id, 3, 50 * USD), Err(Error::CapReached));

    s.env.ledger().set_timestamp(START + PERIOD_SECONDS);
    assert_eq!(s.app.get_plan(&id).spent, 0);
    s.app
        .report_holdings(&SIM, &(55 * USD / 100), &(100 * SHARE_UNIT));
    assert_eq!(s.buy(id, 3, 50 * USD).unwrap().amount, 35 * USD / 10);
}

#[test]
fn never_promises_more_shares_than_the_broker_holds() {
    let s = setup();
    let id = s.plan(rule());
    s.app
        .report_holdings(&SIM, &(55 * USD / 100), &(SHARE_UNIT / 5));
    s.buy(id, 1, 5 * USD).unwrap();
    assert_eq!(s.buy(id, 2, 5 * USD), Err(Error::NotBacked));

    // A broker that sells shares it owes to families is exposed at once.
    assert!(s.app.is_backed(&SIM));
    s.app
        .report_holdings(&SIM, &(55 * USD / 100), &(SHARE_UNIT / 10));
    assert!(!s.app.is_backed(&SIM));
    assert_eq!(s.app.get_holding(&s.member, &SIM), 181_818);
}

#[test]
fn old_prices_and_unknown_companies_are_refused() {
    let s = setup();
    let id = s.plan(rule());
    let unknown = symbol_short!("NOPE");
    assert_eq!(
        s.app
            .try_invest(&id, &s.hash(1), &USD, &unknown, &s.hash(2), &1),
        Err(Ok(Error::NotListed))
    );
    s.env.ledger().set_timestamp(START + 86_401);
    assert_eq!(s.buy(id, 1, 5 * USD), Err(Error::StalePrice));
    s.assert_untouched(id);
}

#[test]
fn a_price_jump_the_agent_did_not_agree_to_is_refused() {
    let s = setup();
    let id = s.plan(rule());
    s.app
        .report_holdings(&SIM, &(55 * USD), &(100 * SHARE_UNIT));
    assert_eq!(
        s.app
            .try_invest(&id, &s.hash(1), &(5 * USD), &SIM, &s.hash(2), &180_000),
        Err(Ok(Error::TooFewShares))
    );
    s.assert_untouched(id);
}

#[test]
fn a_match_too_small_to_buy_anything_is_refused() {
    let s = setup();
    let id = s.plan(rule());
    assert_eq!(s.buy(id, 1, 1), Err(Error::TooFewShares));
    s.assert_untouched(id);
}

#[test]
fn the_agent_can_pause_but_only_the_sponsor_can_resume() {
    let s = setup();
    let id = s.plan(rule());
    s.app.agent_pause(&id);
    assert_eq!(s.buy(id, 1, 5 * USD), Err(Error::PlanPaused));

    // The agent's signature is not enough to resume.
    let resume = MockAuthInvoke {
        contract: &s.app.address,
        fn_name: "set_paused",
        args: (id, false).into_val(&s.env),
        sub_invokes: &[],
    };
    let as_agent = [MockAuth {
        address: &s.agent,
        invoke: &resume,
    }];
    assert!(s
        .app
        .mock_auths(&as_agent)
        .try_set_paused(&id, &false)
        .is_err());

    s.env.mock_all_auths();
    s.app.set_paused(&id, &false);
    s.buy(id, 1, 5 * USD).unwrap();
}

#[test]
fn nobody_but_the_agent_can_invest() {
    let s = setup();
    let id = s.plan(rule());
    for outsider in [&s.sponsor, &s.member, &s.broker] {
        let args = (id, s.hash(1), 5 * USD, SIM, s.hash(2), 1i128);
        let invoke = MockAuthInvoke {
            contract: &s.app.address,
            fn_name: "invest",
            args: args.into_val(&s.env),
            sub_invokes: &[],
        };
        let auth = [MockAuth {
            address: outsider,
            invoke: &invoke,
        }];
        assert!(s
            .app
            .mock_auths(&auth)
            .try_invest(&id, &s.hash(1), &(5 * USD), &SIM, &s.hash(2), &1)
            .is_err());
    }
}

#[test]
fn the_agent_cannot_touch_the_money_or_the_rules() {
    let s = setup();
    let id = s.plan(rule());
    s.env.set_auths(&[]);
    assert!(s.app.try_withdraw(&id).is_err());
    assert!(s.app.try_set_rule(&id, &rule()).is_err());
    assert!(s.app.try_top_up(&id, &USD).is_err());
    assert!(s.app.try_report_holdings(&SIM, &USD, &1).is_err());
    assert!(s.app.try_agent_pause(&id).is_err());

    // Each call needs its own owner's signature, which only `mock_all_auths`
    // provides here; check who was asked for it.
    s.env.mock_all_auths();
    s.app.set_rule(&id, &rule());
    assert_eq!(s.env.auths()[0].0, s.sponsor);
    s.app.report_holdings(&SIM, &USD, &1);
    assert_eq!(s.env.auths()[0].0, s.broker);
    s.app.withdraw(&id);
    assert_eq!(s.env.auths()[0].0, s.sponsor);
}

#[test]
fn the_sponsor_gets_unspent_money_back_even_while_paused() {
    let s = setup();
    let id = s.plan(rule());
    s.buy(id, 1, 5 * USD).unwrap();
    s.app.agent_pause(&id);
    assert_eq!(s.app.withdraw(&id), 20 * USD - USD / 10);
    assert_eq!(s.usd.balance(&s.sponsor), 100 * USD - USD / 10);
    assert_eq!(s.usd.balance(&s.app.address), 0);
    assert_eq!(s.app.try_withdraw(&id), Err(Ok(Error::NotEnoughFunds)));
    // The shares already bought still belong to the family member.
    assert_eq!(s.app.get_holding(&s.member, &SIM), 181_818);
}

#[test]
fn one_plan_cannot_spend_another_plans_money() {
    let s = setup();
    let poor = s
        .app
        .create_plan(&s.sponsor, &s.member, &s.usd.address, &rule(), &(USD / 20));
    s.plan(rule());
    assert_eq!(s.buy(poor, 1, 5 * USD), Err(Error::NotEnoughFunds));
    s.app.top_up(&poor, &USD);
    s.buy(poor, 1, 5 * USD).unwrap();
}

#[test]
fn bad_rules_are_refused() {
    let s = setup();
    let mut none = rule();
    none.match_bps = 0;
    let mut over = rule();
    over.match_bps = 10_001;
    let mut no_cap = rule();
    no_cap.period_cap = 0;
    let mut huge = rule();
    huge.max_purchase = i128::MAX;
    for bad in [none, over, no_cap, huge] {
        assert_eq!(
            s.app
                .try_create_plan(&s.sponsor, &s.member, &s.usd.address, &bad, &USD),
            Err(Ok(Error::InvalidRule))
        );
    }
    assert_eq!(
        s.app
            .try_create_plan(&s.sponsor, &s.member, &s.usd.address, &rule(), &-1),
        Err(Ok(Error::InvalidAmount))
    );
    let fake = s
        .env
        .register_stellar_asset_contract_v2(Address::generate(&s.env));
    assert_eq!(
        s.app
            .try_create_plan(&s.sponsor, &s.member, &fake.address(), &rule(), &0),
        Err(Ok(Error::TokenNotAccepted))
    );
    assert_eq!(s.app.plan_count(), 0);
}

#[test]
fn money_sent_to_a_plans_address_funds_that_plan_only() {
    let s = setup();
    let open = || {
        s.app
            .create_plan(&s.sponsor, &s.member, &s.usd.address, &rule(), &0)
    };
    let (first, second) = (open(), open());
    let address = s.app.deposit_address(&first);
    assert_ne!(address, s.app.deposit_address(&second));
    assert_eq!(s.buy(first, 1, 5 * USD), Err(Error::NotEnoughFunds));

    // What a bridge does: pay an address where nothing is deployed yet.
    s.usd.transfer(&s.sponsor, &address, &(3 * USD));
    assert!(!address.exists());

    assert_eq!(s.app.try_collect(&second), Err(Ok(Error::NothingToCollect)));
    assert_eq!(s.app.collect(&first), 3 * USD);
    assert_eq!(s.app.get_plan(&first).balance, 3 * USD);
    assert_eq!(s.app.get_plan(&second).balance, 0);
    assert_eq!(s.app.try_collect(&first), Err(Ok(Error::NothingToCollect)));
    s.buy(first, 1, 5 * USD).unwrap();

    // The address keeps working, and it doesn't change.
    s.usd.transfer(&s.sponsor, &address, &USD);
    assert_eq!(s.app.deposit_address(&first), address);
    assert_eq!(s.app.collect(&first), USD);
    assert_eq!(s.app.withdraw(&first), 4 * USD - USD / 10);
}

#[test]
fn anyone_can_collect_but_nobody_can_empty_a_deposit_address() {
    let s = setup();
    let id = s
        .app
        .create_plan(&s.sponsor, &s.member, &s.usd.address, &rule(), &0);
    let address = s.app.deposit_address(&id);
    s.usd.transfer(&s.sponsor, &address, &USD);

    s.env.set_auths(&[]);
    assert_eq!(s.app.collect(&id), USD);

    s.env.mock_all_auths();
    s.usd.transfer(&s.sponsor, &address, &USD);
    s.env.set_auths(&[]);
    let inbox = InboxClient::new(&s.env, &address);
    assert!(inbox.try_sweep(&s.usd.address).is_err());
    assert_eq!(s.usd.balance(&address), USD);
}

#[test]
fn the_member_can_lower_the_cap_but_never_raise_it() {
    let s = setup();
    let mut generous = rule();
    generous.match_bps = 1_000;
    let id = s.plan(generous);

    s.app.set_member_cap(&id, &Some(2 * USD));
    assert_eq!(s.env.auths()[0].0, s.member);
    assert_eq!(s.buy(id, 1, 50 * USD).unwrap().amount, 2 * USD);
    assert_eq!(s.buy(id, 2, 50 * USD), Err(Error::CapReached));

    // Asking for more than the sponsor allows changes nothing: $5 in total.
    s.app.set_member_cap(&id, &Some(100 * USD));
    assert_eq!(s.buy(id, 2, 50 * USD).unwrap().amount, 3 * USD);
    assert_eq!(s.buy(id, 3, 50 * USD), Err(Error::CapReached));

    s.app.set_member_cap(&id, &None);
    assert_eq!(s.buy(id, 3, 50 * USD), Err(Error::CapReached));
    assert_eq!(
        s.app.try_set_member_cap(&id, &Some(-1)),
        Err(Ok(Error::InvalidAmount))
    );
}

#[test]
fn a_member_can_stop_investing_and_the_sponsor_cannot_override_it() {
    let s = setup();
    let id = s.plan(rule());
    s.app.set_member_cap(&id, &Some(0));
    s.app.set_rule(&id, &rule());
    assert_eq!(s.buy(id, 1, 5 * USD), Err(Error::CapReached));
    s.assert_untouched(id);

    s.env.set_auths(&[]);
    assert!(s.app.try_set_member_cap(&id, &None).is_err());
}
