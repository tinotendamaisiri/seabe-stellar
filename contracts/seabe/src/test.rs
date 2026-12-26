use super::*;
use soroban_sdk::{
    map, symbol_short,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec, IntoVal,
};

const START: u64 = 1_000_000;
/// Test dollars have 7 decimals, like USDC on Stellar.
const USD: i128 = 10_000_000;
const SIM: Symbol = symbol_short!("SIM");
const NKE: Symbol = symbol_short!("NKE");
const HARARE: Symbol = symbol_short!("HARARE");
const NEW_YORK: Symbol = symbol_short!("NEW_YORK");
const DESK: [u8; 32] = [7; 32];

/// Built first by `stellar contract build`.
const INBOX: &[u8] = include_bytes!("../../../target/wasm32v1-none/release/inbox.wasm");

/// Stands in for Circle's contract: takes the dollars and keeps the letter.
#[contract]
struct TestMessenger;

#[contractimpl]
impl TestMessenger {
    #[allow(clippy::too_many_arguments)]
    pub fn deposit_for_burn_with_hook(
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
    ) {
        caller.require_auth();
        let here = env.current_contract_address();
        token::Client::new(&env, &burn_token).transfer_from(&here, &caller, &here, &amount);
        assert_eq!((destination_domain, max_fee), (26, 0));
        assert_eq!(min_finality_threshold, 2_000);
        assert_eq!(mint_recipient.to_array(), DESK);
        assert_eq!(destination_caller.to_array(), DESK);
        env.storage().instance().set(&0, &hook_data);
    }

    pub fn letter(env: Env) -> Bytes {
        env.storage().instance().get(&0).unwrap()
    }
}

struct Setup {
    env: Env,
    sponsor: Address,
    member: Address,
    son: Address,
    agent: Address,
    broker: Address,
    usd: TokenClient<'static>,
    app: SeabeClient<'static>,
    circle: TestMessengerClient<'static>,
    circle_id: Address,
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
    let circle_id = env.register(TestMessenger, ());
    let desk = Desk {
        domain: 26,
        address: BytesN::from_array(&env, &DESK),
    };
    let config = Config {
        agent: agent.clone(),
        broker: broker.clone(),
        home: HARARE,
        desks: map![&env, (NEW_YORK, desk)],
        messenger: circle_id.clone(),
        tokens: vec![&env, asset.address()],
        inbox_wasm: env.deployer().upload_contract_wasm(INBOX),
        max_price_age: 86_400,
    };
    let id = env.register(Seabe, (config,));
    let s = Setup {
        member: Address::generate(&env),
        son: Address::generate(&env),
        usd: TokenClient::new(&env, &asset.address()),
        app: SeabeClient::new(&env, &id),
        circle: TestMessengerClient::new(&env, &circle_id),
        circle_id,
        env,
        sponsor,
        agent,
        broker,
    };
    s.app
        .report_holdings(&SIM, &(55 * USD / 100), &(100 * SHARE_UNIT));
    s
}

/// Match 2% of purchases up to $50, at most $5 a period, all of it in Harare.
fn rule(env: &Env) -> Rule {
    Rule {
        match_bps: 200,
        period_cap: 5 * USD,
        max_purchase: 50 * USD,
        split: map![env, (HARARE, 10_000)],
    }
}

impl Setup {
    fn hash(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }
    fn plan(&self, rule: Rule) -> u32 {
        self.app.create_plan(
            &self.sponsor,
            &self.family(),
            &self.usd.address,
            &rule,
            &(20 * USD),
        )
    }
    fn family(&self) -> Vec<Address> {
        vec![&self.env, self.member.clone(), self.son.clone()]
    }
    fn purchase(&self, receipt: u8, paid: i128) -> Purchase {
        Purchase {
            member: self.member.clone(),
            receipt: self.hash(receipt),
            paid,
            ticker: SIM,
            evidence: self.hash(200),
            min_shares: 1,
        }
    }
    fn buy(&self, id: u32, receipt: u8, paid: i128) -> Result<Investment, Error> {
        match self.app.try_invest(&id, &self.purchase(receipt, paid)) {
            Ok(ok) => Ok(ok.unwrap()),
            Err(err) => Err(err.unwrap()),
        }
    }
    /// The son buys sneakers, and Nike trades in New York.
    fn buy_abroad(&self, id: u32, receipt: u8, paid: i128) -> Result<i128, Error> {
        let sneakers = Purchase {
            member: self.son.clone(),
            ticker: NKE,
            ..self.purchase(receipt, paid)
        };
        match self.app.try_invest_abroad(&id, &NEW_YORK, &sneakers) {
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
    let id = s.plan(rule(&s.env));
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
    let first = s.plan(rule(&s.env));
    let second = s.plan(rule(&s.env));
    s.buy(first, 1, 5 * USD).unwrap();
    assert!(s.app.is_receipt_used(&s.hash(1)));
    assert_eq!(s.buy(first, 1, 5 * USD), Err(Error::ReceiptUsed));
    assert_eq!(s.buy(second, 1, 5 * USD), Err(Error::ReceiptUsed));
    assert_eq!(s.usd.balance(&s.broker), USD / 10);
}

#[test]
fn an_absurd_purchase_is_refused() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    assert_eq!(s.buy(id, 1, 1_000_000 * USD), Err(Error::PurchaseTooLarge));
    assert_eq!(s.buy(id, 1, i128::MAX), Err(Error::PurchaseTooLarge));
    assert_eq!(s.buy(id, 1, 0), Err(Error::InvalidAmount));
    assert_eq!(s.buy(id, 1, -5 * USD), Err(Error::InvalidAmount));
    s.assert_untouched(id);
}

#[test]
fn the_cap_trims_the_last_match_then_stops_until_the_next_period() {
    let s = setup();
    let mut generous = rule(&s.env);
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
    let id = s.plan(rule(&s.env));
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
    let id = s.plan(rule(&s.env));
    let unknown = symbol_short!("NOPE");
    let mut elsewhere = s.purchase(1, USD);
    elsewhere.ticker = unknown;
    assert_eq!(s.app.try_invest(&id, &elsewhere), Err(Ok(Error::NotListed)));
    s.env.ledger().set_timestamp(START + 86_401);
    assert_eq!(s.buy(id, 1, 5 * USD), Err(Error::StalePrice));
    s.assert_untouched(id);
}

#[test]
fn a_price_jump_the_agent_did_not_agree_to_is_refused() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    s.app
        .report_holdings(&SIM, &(55 * USD), &(100 * SHARE_UNIT));
    let mut careful = s.purchase(1, 5 * USD);
    careful.min_shares = 180_000;
    assert_eq!(
        s.app.try_invest(&id, &careful),
        Err(Ok(Error::TooFewShares))
    );
    s.assert_untouched(id);
}

#[test]
fn a_match_too_small_to_buy_anything_is_refused() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    assert_eq!(s.buy(id, 1, 1), Err(Error::TooFewShares));
    s.assert_untouched(id);
}

#[test]
fn the_agent_can_pause_but_only_the_sponsor_can_resume() {
    let s = setup();
    let id = s.plan(rule(&s.env));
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
    let id = s.plan(rule(&s.env));
    for outsider in [&s.sponsor, &s.member, &s.broker] {
        let args = (id, s.purchase(1, 5 * USD));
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
            .try_invest(&id, &s.purchase(1, 5 * USD))
            .is_err());
    }
}

#[test]
fn the_agent_cannot_touch_the_money_or_the_rules() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    s.env.set_auths(&[]);
    assert!(s.app.try_withdraw(&id).is_err());
    assert!(s.app.try_set_rule(&id, &rule(&s.env)).is_err());
    assert!(s.app.try_top_up(&id, &USD).is_err());
    assert!(s.app.try_report_holdings(&SIM, &USD, &1).is_err());
    assert!(s.app.try_agent_pause(&id).is_err());

    // Each call needs its own owner's signature, which only `mock_all_auths`
    // provides here; check who was asked for it.
    s.env.mock_all_auths();
    s.app.set_rule(&id, &rule(&s.env));
    assert_eq!(s.env.auths()[0].0, s.sponsor);
    s.app.report_holdings(&SIM, &USD, &1);
    assert_eq!(s.env.auths()[0].0, s.broker);
    s.app.withdraw(&id);
    assert_eq!(s.env.auths()[0].0, s.sponsor);
}

#[test]
fn the_sponsor_gets_unspent_money_back_even_while_paused() {
    let s = setup();
    let id = s.plan(rule(&s.env));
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
    let poor = s.app.create_plan(
        &s.sponsor,
        &s.family(),
        &s.usd.address,
        &rule(&s.env),
        &(USD / 20),
    );
    s.plan(rule(&s.env));
    assert_eq!(s.buy(poor, 1, 5 * USD), Err(Error::NotEnoughFunds));
    s.app.top_up(&poor, &USD);
    s.buy(poor, 1, 5 * USD).unwrap();
}

#[test]
fn bad_rules_are_refused() {
    let s = setup();
    let mut none = rule(&s.env);
    none.match_bps = 0;
    let mut over = rule(&s.env);
    over.match_bps = 10_001;
    let mut no_cap = rule(&s.env);
    no_cap.period_cap = 0;
    let mut huge = rule(&s.env);
    huge.max_purchase = i128::MAX;
    for bad in [none, over, no_cap, huge] {
        assert_eq!(
            s.app
                .try_create_plan(&s.sponsor, &s.family(), &s.usd.address, &bad, &USD),
            Err(Ok(Error::InvalidRule))
        );
    }
    assert_eq!(
        s.app
            .try_create_plan(&s.sponsor, &s.family(), &s.usd.address, &rule(&s.env), &-1),
        Err(Ok(Error::InvalidAmount))
    );
    let fake = s
        .env
        .register_stellar_asset_contract_v2(Address::generate(&s.env));
    assert_eq!(
        s.app
            .try_create_plan(&s.sponsor, &s.family(), &fake.address(), &rule(&s.env), &0),
        Err(Ok(Error::TokenNotAccepted))
    );
    assert_eq!(s.app.plan_count(), 0);
}

#[test]
fn money_sent_to_a_plans_address_funds_that_plan_only() {
    let s = setup();
    let open = || {
        s.app
            .create_plan(&s.sponsor, &s.family(), &s.usd.address, &rule(&s.env), &0)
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
        .create_plan(&s.sponsor, &s.family(), &s.usd.address, &rule(&s.env), &0);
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
    let mut generous = rule(&s.env);
    generous.match_bps = 1_000;
    let id = s.plan(generous);

    s.app.set_member_cap(&id, &s.member, &Some(2 * USD));
    assert_eq!(s.env.auths()[0].0, s.member);
    assert_eq!(s.buy(id, 1, 50 * USD).unwrap().amount, 2 * USD);
    assert_eq!(s.buy(id, 2, 50 * USD), Err(Error::CapReached));

    // Asking for more than the sponsor allows changes nothing: $5 in total.
    s.app.set_member_cap(&id, &s.member, &Some(100 * USD));
    assert_eq!(s.buy(id, 2, 50 * USD).unwrap().amount, 3 * USD);
    assert_eq!(s.buy(id, 3, 50 * USD), Err(Error::CapReached));

    s.app.set_member_cap(&id, &s.member, &None);
    assert_eq!(s.buy(id, 3, 50 * USD), Err(Error::CapReached));
    assert_eq!(
        s.app.try_set_member_cap(&id, &s.member, &Some(-1)),
        Err(Ok(Error::InvalidAmount))
    );
}

#[test]
fn a_member_can_stop_investing_and_the_sponsor_cannot_override_it() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    s.app.set_member_cap(&id, &s.member, &Some(0));
    s.app.set_rule(&id, &rule(&s.env));
    assert_eq!(s.buy(id, 1, 5 * USD), Err(Error::CapReached));
    s.assert_untouched(id);

    s.env.set_auths(&[]);
    assert!(s.app.try_set_member_cap(&id, &s.member, &None).is_err());
}

/// Half of the cap for each country, and 10% of every purchase.
fn shared(s: &Setup) -> u32 {
    s.plan(Rule {
        match_bps: 1_000,
        split: map![&s.env, (HARARE, 5_000), (NEW_YORK, 5_000)],
        ..rule(&s.env)
    })
}

#[test]
fn a_purchase_abroad_sends_dollars_with_an_order_nobody_can_change() {
    let s = setup();
    let id = shared(&s);
    assert_eq!(s.buy_abroad(id, 1, 12 * USD), Ok(12 * USD / 10));
    assert_eq!(s.usd.balance(&s.circle_id), 12 * USD / 10);
    assert_eq!(s.app.get_plan(&id).balance, 20 * USD - 12 * USD / 10);
    // Shares abroad are counted there, not here.
    assert_eq!(s.app.get_holding(&s.son, &NKE), 0);

    let letter = s.circle.letter();
    let text = |address: &Address| {
        let mut letters = [0u8; 56];
        address.to_string().copy_into_slice(&mut letters);
        Bytes::from_array(&s.env, &letters)
    };
    assert_eq!(letter.len(), 192);
    assert_eq!(letter.slice(..56), text(&s.son));
    assert_eq!(letter.slice(56..59), Bytes::from_slice(&s.env, b"NKE"));
    assert_eq!(letter.slice(59..88), Bytes::from_array(&s.env, &[0; 29]));
    assert_eq!(
        letter.slice(88..104),
        Bytes::from_array(&s.env, &1i128.to_be_bytes())
    );
    assert_eq!(letter.slice(104..136), Bytes::from(s.hash(1)));
    assert_eq!(letter.slice(136..), text(&s.app.deposit_address(&id)));

    // The same payment can't be used again, in either country.
    assert_eq!(s.buy_abroad(id, 1, 12 * USD), Err(Error::ReceiptUsed));
    assert_eq!(s.buy(id, 1, 12 * USD), Err(Error::ReceiptUsed));
}

#[test]
fn each_country_gets_no_more_than_its_part_of_the_cap() {
    let s = setup();
    let id = shared(&s);
    // 10% of $50 is $5, but New York's part is $2.50.
    assert_eq!(s.buy_abroad(id, 1, 50 * USD), Ok(25 * USD / 10));
    assert_eq!(s.buy_abroad(id, 2, 50 * USD), Err(Error::CapReached));
    // Harare's part is still there for Mom.
    assert_eq!(s.buy(id, 2, 50 * USD).unwrap().amount, 25 * USD / 10);
    assert_eq!(s.buy(id, 3, 50 * USD), Err(Error::CapReached));

    s.env.ledger().set_timestamp(START + PERIOD_SECONDS);
    assert_eq!(s.buy_abroad(id, 3, 50 * USD), Ok(25 * USD / 10));
}

#[test]
fn one_members_own_cap_leaves_the_others_alone() {
    let s = setup();
    let id = shared(&s);
    s.app.set_member_cap(&id, &s.member, &Some(0));
    assert_eq!(s.buy(id, 1, 5 * USD), Err(Error::CapReached));
    s.buy_abroad(id, 1, 5 * USD).unwrap();
}

#[test]
fn strangers_and_unknown_markets_are_refused() {
    let s = setup();
    let id = shared(&s);
    let stranger = Address::generate(&s.env);
    let mut purchase = s.purchase(1, 5 * USD);
    purchase.member = stranger.clone();
    assert_eq!(
        s.app.try_invest(&id, &purchase),
        Err(Ok(Error::NotInFamily))
    );
    assert_eq!(
        s.app.try_set_member_cap(&id, &stranger, &Some(0)),
        Err(Ok(Error::NotInFamily))
    );
    // The home market is paid on Stellar, so there is no desk to send to.
    for market in [HARARE, symbol_short!("PARIS")] {
        assert_eq!(
            s.app
                .try_invest_abroad(&id, &market, &s.purchase(1, 5 * USD)),
            Err(Ok(Error::UnknownMarket))
        );
    }
    s.assert_untouched(id);
}

#[test]
fn a_split_must_cover_the_whole_cap_with_known_markets() {
    let s = setup();
    let with = |split| Rule {
        split,
        ..rule(&s.env)
    };
    let open = |rule: &Rule| {
        s.app
            .try_create_plan(&s.sponsor, &s.family(), &s.usd.address, rule, &0)
            .map(|_| ())
    };
    let short = with(map![&s.env, (HARARE, 5_000), (NEW_YORK, 4_999)]);
    let over = with(map![&s.env, (HARARE, 5_000), (NEW_YORK, 5_001)]);
    let empty = with(Map::new(&s.env));
    for bad in [short, over, empty] {
        assert_eq!(open(&bad), Err(Ok(Error::InvalidRule)));
    }
    let paris = with(map![&s.env, (symbol_short!("PARIS"), 10_000)]);
    assert_eq!(open(&paris), Err(Ok(Error::UnknownMarket)));
}

#[test]
fn dollars_leave_in_steps_that_arrive_whole() {
    let s = setup();
    let id = shared(&s);
    // 10% of $1.2345678 is $0.12345678. CCTP carries 6 decimals of it.
    assert_eq!(s.buy_abroad(id, 1, 12_345_678), Ok(1_234_560));
    // Less than a millionth of a dollar can't travel.
    assert_eq!(s.buy_abroad(id, 2, 99), Err(Error::TooFewShares));
}
