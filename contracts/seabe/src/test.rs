extern crate std;

use super::*;
use ed25519_dalek::{Signer, SigningKey};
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
const SCREEN: Symbol = symbol_short!("SCREEN");
const TOKENS: Symbol = symbol_short!("TOKENS");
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

/// A cent a minute for up to 2 hours per app and day, a cent per 1,000 tokens
/// for up to 100,000, and at most $5 a period, all of it in Harare.
fn rule(env: &Env) -> Rule {
    let minutes = Rate {
        price: USD / 100,
        per: 1,
        daily_max: 120,
    };
    let tokens = Rate {
        price: USD / 100,
        per: 1_000,
        daily_max: 100_000,
    };
    Rule {
        rates: map![env, (SCREEN, minutes), (TOKENS, tokens)],
        period_cap: 5 * USD,
        split: map![env, (HARARE, 10_000)],
    }
}

/// The same with ten times the rate for screen time, to reach the caps sooner.
fn generous(env: &Env) -> Rule {
    let mut rule = rule(env);
    let mut minutes = rule.rates.get(SCREEN).unwrap();
    minutes.price = USD / 10;
    rule.rates.set(SCREEN, minutes);
    rule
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
    fn usage(&self, day: u8, minutes: u64) -> Usage {
        Usage {
            member: self.member.clone(),
            kind: SCREEN,
            day: self.hash(day),
            units: minutes,
            ticker: SIM,
            evidence: self.hash(200),
            min_shares: 1,
        }
    }
    fn invest(&self, id: u32, usage: Usage) -> Result<Investment, Error> {
        match self.app.try_invest(&id, &usage) {
            Ok(ok) => Ok(ok.unwrap()),
            Err(err) => Err(err.unwrap()),
        }
    }
    fn buy(&self, id: u32, day: u8, minutes: u64) -> Result<Investment, Error> {
        self.invest(id, self.usage(day, minutes))
    }
    /// The son's app belongs to a company that trades in New York.
    fn buy_abroad(&self, id: u32, day: u8, minutes: u64) -> Result<i128, Error> {
        let usage = Usage {
            member: self.son.clone(),
            ticker: NKE,
            ..self.usage(day, minutes)
        };
        match self.app.try_invest_abroad(&id, &NEW_YORK, &usage) {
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
fn screen_time_becomes_shares() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    let got = s.buy(id, 1, 10).unwrap();
    // 10 minutes at a cent each is 10 cents, which buys 0.181818 of a $0.55 share.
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
fn ai_tokens_are_paid_by_the_thousand() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    let mut tokens = s.usage(1, 12_500);
    tokens.kind = TOKENS;
    assert_eq!(s.invest(id, tokens).unwrap().amount, USD / 8);
}

#[test]
fn a_kind_of_use_without_a_rate_is_refused() {
    let s = setup();
    let mut only_screen = rule(&s.env);
    only_screen.rates.remove(TOKENS);
    let id = s.plan(only_screen);
    let mut tokens = s.usage(1, 5_000);
    tokens.kind = TOKENS;
    assert_eq!(s.invest(id, tokens), Err(Error::NoRate));
    s.assert_untouched(id);
}

#[test]
fn each_minute_counts_once_even_across_plans() {
    let s = setup();
    let first = s.plan(rule(&s.env));
    let second = s.plan(rule(&s.env));
    s.buy(first, 1, 10).unwrap();
    assert_eq!(s.app.get_counted(&s.hash(1)), 10);
    assert_eq!(s.buy(first, 1, 10), Err(Error::AlreadyCounted));
    assert_eq!(s.buy(first, 1, 9), Err(Error::AlreadyCounted));
    assert_eq!(s.buy(second, 1, 10), Err(Error::AlreadyCounted));
    assert_eq!(s.usd.balance(&s.broker), USD / 10);

    // Later the same day only the new minutes count.
    assert_eq!(s.buy(first, 1, 25).unwrap().amount, 15 * USD / 100);
    assert_eq!(s.app.get_counted(&s.hash(1)), 25);
}

#[test]
fn scrolling_past_the_daily_maximum_earns_nothing() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    assert_eq!(s.buy(id, 1, 100).unwrap().amount, USD);
    // 20 minutes are left of this app's 120.
    assert_eq!(s.buy(id, 1, u64::MAX).unwrap().amount, USD / 5);
    assert_eq!(s.buy(id, 1, u64::MAX), Err(Error::AlreadyCounted));
    assert_eq!(s.buy(id, 2, 300).unwrap().amount, 120 * USD / 100);
    assert_eq!(s.buy(id, 2, 301), Err(Error::DailyMaxReached));
    assert_eq!(s.buy(id, 3, 0), Err(Error::InvalidAmount));
}

#[test]
fn the_cap_trims_the_last_buy_then_stops_until_the_next_period() {
    let s = setup();
    let id = s.plan(generous(&s.env));
    // 35 minutes at 10 cents are $3.50, so the second buy gets the last $1.50.
    assert_eq!(s.buy(id, 1, 35).unwrap().amount, 35 * USD / 10);
    assert_eq!(s.buy(id, 2, 35).unwrap().amount, 15 * USD / 10);
    assert_eq!(s.buy(id, 3, 35), Err(Error::CapReached));

    s.env.ledger().set_timestamp(START + PERIOD_SECONDS - 1);
    assert_eq!(s.buy(id, 3, 35), Err(Error::CapReached));

    s.env.ledger().set_timestamp(START + PERIOD_SECONDS);
    assert_eq!(s.app.get_plan(&id).spent, 0);
    s.app
        .report_holdings(&SIM, &(55 * USD / 100), &(100 * SHARE_UNIT));
    assert_eq!(s.buy(id, 3, 35).unwrap().amount, 35 * USD / 10);
}

#[test]
fn never_promises_more_shares_than_the_broker_holds() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    s.app
        .report_holdings(&SIM, &(55 * USD / 100), &(SHARE_UNIT / 5));
    s.buy(id, 1, 10).unwrap();
    assert_eq!(s.buy(id, 2, 10), Err(Error::NotBacked));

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
    let mut elsewhere = s.usage(1, 10);
    elsewhere.ticker = unknown;
    assert_eq!(s.app.try_invest(&id, &elsewhere), Err(Ok(Error::NotListed)));
    s.env.ledger().set_timestamp(START + 86_401);
    assert_eq!(s.buy(id, 1, 10), Err(Error::StalePrice));
    s.assert_untouched(id);
}

#[test]
fn a_price_jump_the_agent_did_not_agree_to_is_refused() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    s.app
        .report_holdings(&SIM, &(55 * USD), &(100 * SHARE_UNIT));
    let mut careful = s.usage(1, 10);
    careful.min_shares = 180_000;
    assert_eq!(
        s.app.try_invest(&id, &careful),
        Err(Ok(Error::TooFewShares))
    );
    s.assert_untouched(id);
}

#[test]
fn an_amount_too_small_to_buy_anything_is_refused() {
    let s = setup();
    let mut tiny = rule(&s.env);
    let mut minutes = tiny.rates.get(SCREEN).unwrap();
    minutes.price = 1;
    tiny.rates.set(SCREEN, minutes);
    let id = s.plan(tiny);
    assert_eq!(s.buy(id, 1, 1), Err(Error::TooFewShares));
    s.assert_untouched(id);
}

#[test]
fn the_agent_can_pause_but_only_the_sponsor_can_resume() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    s.app.agent_pause(&id);
    assert_eq!(s.buy(id, 1, 10), Err(Error::PlanPaused));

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
    s.buy(id, 1, 10).unwrap();
}

#[test]
fn nobody_but_the_agent_can_invest() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    for outsider in [&s.sponsor, &s.member, &s.broker] {
        let args = (id, s.usage(1, 10));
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
            .try_invest(&id, &s.usage(1, 10))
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
    s.buy(id, 1, 10).unwrap();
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
    assert_eq!(s.buy(poor, 1, 10), Err(Error::NotEnoughFunds));
    s.app.top_up(&poor, &USD);
    s.buy(poor, 1, 10).unwrap();
}

#[test]
fn bad_rules_are_refused() {
    let s = setup();
    let with = |price, per, daily_max| {
        let mut rule = rule(&s.env);
        let rate = Rate {
            price,
            per,
            daily_max,
        };
        rule.rates.set(SCREEN, rate);
        rule
    };
    let mut no_rates = rule(&s.env);
    no_rates.rates = Map::new(&s.env);
    let mut no_cap = rule(&s.env);
    no_cap.period_cap = 0;
    let bad = [
        no_rates,
        no_cap,
        with(0, 1, 1),
        with(i128::MAX, 1, 1),
        with(1, 0, 1),
        with(1, 1, 0),
    ];
    for bad in bad {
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
    assert_eq!(s.buy(first, 1, 10), Err(Error::NotEnoughFunds));

    // What a bridge does: pay an address where nothing is deployed yet.
    s.usd.transfer(&s.sponsor, &address, &(3 * USD));
    assert!(!address.exists());

    assert_eq!(s.app.try_collect(&second), Err(Ok(Error::NothingToCollect)));
    assert_eq!(s.app.collect(&first), 3 * USD);
    assert_eq!(s.app.get_plan(&first).balance, 3 * USD);
    assert_eq!(s.app.get_plan(&second).balance, 0);
    assert_eq!(s.app.try_collect(&first), Err(Ok(Error::NothingToCollect)));
    s.buy(first, 1, 10).unwrap();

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
    let id = s.plan(generous(&s.env));

    s.app.set_member_cap(&id, &s.member, &Some(2 * USD));
    assert_eq!(s.env.auths()[0].0, s.member);
    assert_eq!(s.buy(id, 1, 50).unwrap().amount, 2 * USD);
    assert_eq!(s.buy(id, 2, 50), Err(Error::CapReached));

    // Asking for more than the sponsor allows changes nothing: $5 in total.
    s.app.set_member_cap(&id, &s.member, &Some(100 * USD));
    assert_eq!(s.buy(id, 2, 50).unwrap().amount, 3 * USD);
    assert_eq!(s.buy(id, 3, 50), Err(Error::CapReached));

    s.app.set_member_cap(&id, &s.member, &None);
    assert_eq!(s.buy(id, 3, 50), Err(Error::CapReached));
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
    assert_eq!(s.buy(id, 1, 10), Err(Error::CapReached));
    s.assert_untouched(id);

    s.env.set_auths(&[]);
    assert!(s.app.try_set_member_cap(&id, &s.member, &None).is_err());
}

/// Half of the cap for each country, and 10 cents a minute.
fn shared(s: &Setup) -> u32 {
    s.plan(Rule {
        split: map![&s.env, (HARARE, 5_000), (NEW_YORK, 5_000)],
        ..generous(&s.env)
    })
}

#[test]
fn buying_abroad_sends_dollars_with_an_order_nobody_can_change() {
    let s = setup();
    let id = shared(&s);
    assert_eq!(s.buy_abroad(id, 1, 12), Ok(12 * USD / 10));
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
    let mut day_and_units = Bytes::from(s.hash(1));
    day_and_units.extend_from_array(&12u64.to_be_bytes());
    let receipt = s.env.crypto().sha256(&day_and_units).to_bytes();
    assert_eq!(letter.slice(104..136), Bytes::from(receipt));
    assert_eq!(letter.slice(136..), text(&s.app.deposit_address(&id)));

    // The same minutes can't be used again, in either country.
    assert_eq!(s.buy_abroad(id, 1, 12), Err(Error::AlreadyCounted));
    assert_eq!(s.buy(id, 1, 12), Err(Error::AlreadyCounted));
}

#[test]
fn each_country_gets_no_more_than_its_part_of_the_cap() {
    let s = setup();
    let id = shared(&s);
    // 50 minutes are $5, but New York's part is $2.50.
    assert_eq!(s.buy_abroad(id, 1, 50), Ok(25 * USD / 10));
    assert_eq!(s.buy_abroad(id, 2, 50), Err(Error::CapReached));
    // Harare's part is still there for Mom.
    assert_eq!(s.buy(id, 2, 50).unwrap().amount, 25 * USD / 10);
    assert_eq!(s.buy(id, 3, 50), Err(Error::CapReached));

    s.env.ledger().set_timestamp(START + PERIOD_SECONDS);
    assert_eq!(s.buy_abroad(id, 3, 50), Ok(25 * USD / 10));
}

#[test]
fn one_members_own_cap_leaves_the_others_alone() {
    let s = setup();
    let id = shared(&s);
    s.app.set_member_cap(&id, &s.member, &Some(0));
    assert_eq!(s.buy(id, 1, 10), Err(Error::CapReached));
    s.buy_abroad(id, 1, 10).unwrap();
}

#[test]
fn strangers_and_unknown_markets_are_refused() {
    let s = setup();
    let id = shared(&s);
    let stranger = Address::generate(&s.env);
    let mut usage = s.usage(1, 10);
    usage.member = stranger.clone();
    assert_eq!(s.app.try_invest(&id, &usage), Err(Ok(Error::NotInFamily)));
    assert_eq!(
        s.app.try_set_member_cap(&id, &stranger, &Some(0)),
        Err(Ok(Error::NotInFamily))
    );
    // The home market is paid on Stellar, so there is no desk to send to.
    for market in [HARARE, symbol_short!("PARIS")] {
        assert_eq!(
            s.app.try_invest_abroad(&id, &market, &s.usage(1, 10)),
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
    let priced = |price| {
        let mut rule = generous(&s.env);
        let mut minutes = rule.rates.get(SCREEN).unwrap();
        minutes.price = price;
        rule.rates.set(SCREEN, minutes);
        rule.split = map![&s.env, (NEW_YORK, 10_000)];
        s.plan(rule)
    };
    // $0.1234567 for a minute. CCTP carries 6 decimals of it.
    assert_eq!(s.buy_abroad(priced(1_234_567), 1, 1), Ok(1_234_560));
    // Less than a millionth of a dollar can't travel.
    assert_eq!(s.buy_abroad(priced(9), 2, 1), Err(Error::TooFewShares));
}

/// Stellar's payment channel, built unchanged from the commit in the README.
const CHANNEL: &[u8] = include_bytes!("../../../channel/channel.wasm");

#[contractclient(name = "TestChannelClient")]
#[allow(dead_code)]
trait TestChannel {
    fn prepare_commitment(env: Env, amount: i128) -> Bytes;
    fn balance(env: Env) -> i128;
}

/// A computer's own key, and a channel with $2 that leads to plan `id`.
fn channel(s: &Setup, id: u32) -> (SigningKey, TestChannelClient<'static>) {
    let key = SigningKey::from_bytes(&[42; 32]);
    let public = BytesN::from_array(&s.env, &key.verifying_key().to_bytes());
    // The sponsor approves the opening, which the test environment does for them.
    s.env.mock_all_auths_allowing_non_root_auth();
    let address = s.env.register(
        CHANNEL,
        (
            s.usd.address.clone(),
            s.sponsor.clone(),
            public,
            s.app.deposit_address(&id),
            2 * USD,
            100u32,
        ),
    );
    s.env.mock_all_auths();
    (key, TestChannelClient::new(&s.env, &address))
}

fn sign(s: &Setup, key: &SigningKey, channel: &TestChannelClient, total: i128) -> BytesN<64> {
    let message: std::vec::Vec<u8> = channel.prepare_commitment(&total).iter().collect();
    BytesN::from_array(&s.env, &key.sign(&message).to_bytes())
}

#[test]
fn signed_token_payments_fill_the_pot_and_count_once() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    let (key, channel) = channel(&s, id);
    // 5,000 tokens at a cent per thousand, then 7,000 more. Each signature
    // covers everything so far, so the last one is enough.
    let first = sign(&s, &key, &channel, 5 * USD / 100);
    assert_eq!(
        s.app
            .settle(&id, &channel.address, &(5 * USD / 100), &first),
        5 * USD / 100
    );
    let second = sign(&s, &key, &channel, 12 * USD / 100);
    assert_eq!(
        s.app
            .settle(&id, &channel.address, &(12 * USD / 100), &second),
        7 * USD / 100
    );
    for (total, old) in [(5, &first), (12, &second)] {
        let again = s
            .app
            .try_settle(&id, &channel.address, &(total * USD / 100), old);
        assert_eq!(again, Err(Ok(Error::NothingToCollect)));
    }
    assert_eq!(s.app.get_plan(&id).balance, 20 * USD + 12 * USD / 100);
    assert_eq!(channel.balance(), 188 * USD / 100);
}

#[test]
fn a_channel_pays_only_what_was_signed_and_only_its_own_plan() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    let other = s
        .app
        .create_plan(&s.sponsor, &s.family(), &s.usd.address, &rule(&s.env), &0);
    let (key, channel) = channel(&s, id);
    let signature = sign(&s, &key, &channel, USD);
    let more = s
        .app
        .try_settle(&id, &channel.address, &(2 * USD), &signature);
    assert!(more.is_err());
    let elsewhere = s.app.try_settle(&other, &channel.address, &USD, &signature);
    assert!(elsewhere.is_err());
    assert_eq!(channel.balance(), 2 * USD);
    assert_eq!(s.app.get_plan(&other).balance, 0);
}

#[test]
fn devices_report_a_day_together() {
    let s = setup();
    let [phone, computer] = [symbol_short!("PHONE"), symbol_short!("COMPUTER")];
    let [time, count, about] = [s.hash(1), s.hash(2), s.hash(3)];
    let report = |source: &Symbol, bits: &[usize], units: u64| {
        let mut all = [0u8; 180];
        for bit in bits {
            all[bit / 8] |= 1 << (bit % 8);
        }
        let seen = BytesN::from_array(&s.env, &all);
        let day = time.clone();
        s.app.report(
            source,
            &vec![&s.env, Minutes { day, seen }],
            &vec![
                &s.env,
                Tokens {
                    day: count.clone(),
                    units,
                },
            ],
            &Note {
                about: about.clone(),
                sealed: Bytes::from_slice(&s.env, b"sealed"),
            },
        );
    };
    report(&phone, &[0, 600, 601], 3_000);
    assert_eq!(s.app.get_minutes(&time), 3);
    // The computer saw 601 as well, and one minute of its own.
    report(&computer, &[601, 1439], 50_000);
    assert_eq!(s.app.get_minutes(&time), 4);
    // An older report changes nothing.
    report(&phone, &[600], 2_000);
    assert_eq!(s.app.get_minutes(&time), 4);
    let tokens = map![&s.env, (phone, 3_000), (computer, 50_000)];
    assert_eq!(s.app.get_reported(&count), tokens);
    assert_eq!(s.app.get_note(&about).unwrap().len(), 6);
    assert_eq!(s.app.get_minutes(&s.hash(9)), 0);
}

#[test]
fn only_a_member_can_pick_the_share_for_an_app() {
    let s = setup();
    let id = s.plan(rule(&s.env));
    let app = s.hash(9);
    assert_eq!(s.app.get_choice(&id, &app), None);
    s.app.choose(&id, &s.member, &app, &NKE);
    assert_eq!(s.app.get_choice(&id, &app), Some(NKE));
    let stranger = Address::generate(&s.env);
    let refused = s.app.try_choose(&id, &stranger, &app, &SIM);
    assert_eq!(refused, Err(Ok(Error::NotInFamily)));
    // The agent can't answer its own question.
    s.env.set_auths(&[]);
    assert!(s.app.try_choose(&id, &s.member, &app, &SIM).is_err());
    assert_eq!(s.app.get_choice(&id, &app), Some(NKE));
}

#[test]
fn an_app_is_learned_once_for_every_family() {
    let s = setup();
    let app = s.hash(7);
    assert_eq!(s.app.get_known(&app), None);
    let first = Bytes::from_slice(&s.env, b"{}");
    s.app.learn(&app, &first);
    assert_eq!(s.app.get_known(&app), Some(first));
    // Companies get sold, so a later look replaces it.
    let later = Bytes::from_slice(&s.env, b"{\"owner\":\"x\"}");
    s.app.learn(&app, &later);
    assert_eq!(s.app.get_known(&app), Some(later));
}
