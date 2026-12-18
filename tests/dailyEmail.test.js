// The daily email (handover 11/12/2026 (c); handover 17/12/2026 (b)): its
// versions and sections, when it is not sent, the switch-off links, the
// paywall and the student news.
// Node 22.18+ runs the .ts files directly (type stripping).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bestCashback, bestGiftCard, boostLine, studentForEmail, studentLine, studentNews, planEmail, renderDailyEmail, orderFavourites, topBoosts,
  payingMost, strategyOfDay, tipOfDay, firstSentence, londonDay,
} from '../supabase/functions/daily-boost-digest/digest.ts';
import { signUnsubscribe, verifyUnsubscribe, unsubscribeQuery, prefsOff } from '../supabase/functions/_shared/emailToken.ts';

const SECRET = 'test-secret-not-real';
const UID = '0a1b2c3d-1111-4222-8333-444455556666';
const LINKS = { student: 'https://x/stu', all: 'https://x/all', settings: 'https://x/settings' };

const FAV = (name, extra = {}) => ({ storeId: name, storeName: name, storeSlug: name.toLowerCase(), boosts: [], cashback: null, giftCard: null, student: null, ...extra });
const PRO = { favourites_on: true, student_on: true, is_student: true, can_see_pro: true };

test('best rates: the highest cashback (with its range) and gift card; retired platforms out; no stacks', () => {
  const cb = bestCashback([
    { platform: 'quidco', rate: 6, rate_breakdown: [{ rate: 2 }, { rate: 6 }] },
    { platform: 'rakuten', rate: 4 },
    { platform: 'topcashback', rate: 20 },
  ]);
  assert.deepEqual(cb, { platform: 'Quidco', rate: 6, text: '2%–6%' });
  assert.deepEqual(bestCashback([], true), { platform: 'NX Rewards', rate: 10, text: '10%' });
  assert.equal(bestCashback([]), null);
  assert.deepEqual(bestGiftCard([{ platform: 'jamdoughnut', discount_pct: 7 }, { platform: 'quidco-giftcards', discount_pct: 8 }]), {
    platform: 'Quidco Gift Cards', pct: 8, text: '8%',
  });
  assert.equal(bestCashback([{ platform: 'quidco', rate: 75, conditions: 'Up to' }]).text, 'up to 75%');
  assert.equal(boostLine({ platform: 'quidco', event: 'rate_up', old_rate: 4, new_rate: 6 }), 'Quidco: 4% → 6%');
});

const APP = 'https://snapgain.uk';
const TOP_ROWS = [
  { store_id: 'c', store_name: 'Currys', platform: 'quidco', offer_table: 'cashback', event: 'rate_up', old_rate: 2, new_rate: 6 },
  { store_id: 'c', store_name: 'Currys', platform: 'jamdoughnut', offer_table: 'gift_card', event: 'entered_boost', old_rate: null, new_rate: 9 },
  { store_id: 'a', store_name: 'ASOS', platform: 'rakuten', offer_table: 'cashback', event: 'rate_up', old_rate: 4, new_rate: 12 },
  { store_id: 'b', store_name: 'Boots', platform: 'avios', offer_table: 'points', event: 'rate_up', old_rate: 2, new_rate: 20 },
  { store_id: 'g', store_name: 'Gift Only', platform: 'everup', offer_table: 'gift_card', event: 'entered_boost', old_rate: null, new_rate: 4 },
  { store_id: 't', store_name: 'Retired', platform: 'topcashback', offer_table: 'cashback', event: 'rate_up', old_rate: 1, new_rate: 50 },
  { store_id: 'z', store_name: 'No rate', platform: 'quidco', offer_table: 'cashback', event: 'entered_boost', old_rate: null, new_rate: null },
];
const PAYING_ROWS = [
  { store_id: 'p', store_name: 'VPN One', platform: 'quidco', rate: 75, conditions: 'Up to' },
  { store_id: 's', store_name: 'Surf', platform: 'quidco', rate: 73.5 },
  { store_id: 's', store_name: 'Surf', platform: 'rakuten', rate: 40 },
  { store_id: 'a', store_name: 'ASOS', platform: 'rakuten', rate: 12 }, // already in Boosted today
  { store_id: 'r', store_name: 'Retired', platform: 'topcashback', rate: 90 },
  { store_id: 'n', store_name: 'No rate', platform: 'quidco', rate: null },
];
const TOP = topBoosts(TOP_ROWS);
const PAYING = payingMost(PAYING_ROWS, new Set(TOP.map((t) => t.storeId)));
const STRATEGY = strategyOfDay([
  {
    slug: 'barclaycard-avios',
    title: 'Barclaycard Avios: 1 Avios per £1 on a Mastercard',
    description: 'A Mastercard is accepted in more places than Amex. The Barclaycard Avios earns 1 Avios per £1.',
    hero_return_label: '1 Avios per £1 spent',
  },
]);
const TIP = { day: 1, title: 'Start with a store you already use', body: 'Search the shop you buy from most.', link: '/search' };
const EXTRAS = { top: TOP, paying: PAYING, strategy: STRATEGY, tip: TIP };
const FREE = { ...PRO, can_see_pro: false };
const ARGOS = FAV('Argos', { cashback: { platform: 'Quidco', rate: 3, text: '3%' } });
const ASOS_FAV = FAV('ASOS', { boosts: ['Rakuten: 4% → 12%'], cashback: { platform: 'Rakuten', rate: 12, text: '12%' }, giftCard: { platform: 'JamDoughnut', pct: 5, text: '5%' } });
const render = (plan, userName = 'Sam') => renderDailyEmail({ userName, ...plan, appUrl: APP, links: LINKS });
const visible = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const hrefs = (html) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
/** The h2 titles of the email, in order. */
const sections = (html) => [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]);
/** The visible text between two section titles. */
const between = (html, from, to) => {
  const v = visible(html);
  const i = v.indexOf(from);
  const j = to ? v.indexOf(to, i + 1) : v.length;
  return v.slice(i, j < 0 ? v.length : j);
};

test('top boosts: one entry per store, percentages first by rate, then Avios; retired and rateless out; max', () => {
  assert.deepEqual(TOP.map((t) => t.storeName), ['ASOS', 'Currys', 'Gift Only', 'Boots']);
  assert.deepEqual(TOP[1].boosts, ['Quidco: 2% → 6%', 'JamDoughnut: now boosted (9%)']);
  assert.deepEqual(TOP[3].boosts, ['Avios: 2 Avios/£ → 20 Avios/£']);
  // The free email's rate: cashback, else Avios; never a gift card.
  assert.deepEqual(TOP.map((t) => t.headline), ['12%', '6%', null, '20 Avios per £1']);
  assert.equal(topBoosts(TOP_ROWS, 2).length, 2);
  assert.deepEqual(topBoosts([]), []);
});

test('paying the most: best cashback per store, highest first, "up to" kept; boosted, retired and rateless out', () => {
  assert.deepEqual(PAYING.map((p) => [p.storeName, p.headline, p.cashback.platform]), [
    ['VPN One', 'up to 75%', 'Quidco'],
    ['Surf', '73.5%', 'Quidco'],
  ]);
  assert.equal(payingMost(PAYING_ROWS).length, 3); // ASOS back without the skip list
  assert.equal(payingMost(PAYING_ROWS, new Set(), 1).length, 1);
});

test('paying the most: only everyday stores (gift card, featured or favourite) when the set is given', () => {
  const rows = [
    { store_id: 'vpn', store_name: 'Some VPN', platform: 'quidco', rate: 75, conditions: 'Up to' }, // no gift card
    { store_id: 'argos', store_name: 'Argos', platform: 'quidco', rate: 18, conditions: 'Up to' }, // gift card + featured
    { store_id: 'fav', store_name: 'Favourite', platform: 'rakuten', rate: 6 }, // someone's favourite
    { store_id: 'boosted', store_name: 'Boosted', platform: 'quidco', rate: 30 }, // in Boosted today
  ];
  const everyday = new Set(['argos', 'fav', 'boosted']);
  assert.deepEqual(
    payingMost(rows, new Set(['boosted']), 5, everyday).map((p) => [p.storeName, p.headline]),
    [['Argos', 'up to 18%'], ['Favourite', '6%']]
  );
  assert.equal(payingMost(rows, new Set(), 5, new Set()).length, 0); // empty set: nothing qualifies
  assert.equal(payingMost(rows).length, 4); // no set: as before
});

test('strategy of the day: rotates by London day; first sentence only', () => {
  const rows = [{ slug: 'a', title: 'A', description: 'First one. More.' }, { slug: 'b', title: 'B', description: 'Second.' }, { slug: 'c', title: 'C' }];
  const d1 = strategyOfDay(rows, '2026-12-18T10:00:00Z');
  const d2 = strategyOfDay(rows, '2026-12-19T10:00:00Z');
  assert.notEqual(d1.slug, d2.slug);
  assert.equal(strategyOfDay(rows, '2026-12-18T23:59:00Z').slug, d1.slug); // still 18/12 in London
  assert.equal(strategyOfDay([], '2026-12-18T10:00:00Z'), null);
  assert.equal(STRATEGY.when, 'A Mastercard is accepted in more places than Amex.');
  assert.equal(STRATEGY.label, '1 Avios per £1 spent');
  assert.equal(firstSentence('Nectar converts to Avios at 400:250 (1.6:1). Annual fuel.'), 'Nectar converts to Avios at 400:250 (1.6:1).');
  const long = firstSentence('word '.repeat(80));
  assert.ok(long.length <= 220 && long.endsWith('…'));
});

test('tip of the day: tip 1 on the sign-up day, then one a day, then back to the start', () => {
  const tips = [3, 1, 2].map((day) => ({ day, title: `T${day}`, body: 'b', link: null }));
  const signup = '2026-12-01T22:30:00Z'; // 1 Dec in London
  assert.equal(tipOfDay(tips, signup, '2026-12-01T23:30:00Z').day, 1);
  assert.equal(tipOfDay(tips, signup, '2026-12-02T10:00:00Z').day, 2);
  assert.equal(tipOfDay(tips, signup, '2026-12-03T10:00:00Z').day, 3);
  assert.equal(tipOfDay(tips, signup, '2026-12-04T10:00:00Z').day, 1);
  assert.equal(tipOfDay(tips, null, '2026-12-04T10:00:00Z').day, 1);
  assert.equal(tipOfDay([], signup), null);
  // Summer time: 23:30 UTC on 30 June is already 1 July in London.
  assert.equal(londonDay('2026-06-30T23:30:00Z') - londonDay('2026-06-30T12:00:00Z'), 1);
});

// The five cases of the handover (17/12/2026 (b), item 5).

test('1. subscriber with favourites: the general email, every section in order', () => {
  const news = studentNews(
    [{ store_id: 'fm', store_name: 'Franco Manca', platform: 'studentbeans', discount_pct: 20, is_general: true, title: '20% off food and drink', channel: 'instore', first_seen_at: '2026-12-12T05:00:00Z' }],
    '2026-12-11T11:00:00Z'
  );
  const favs = [ARGOS, { ...ASOS_FAV, student: studentForEmail([{ platform: 'studentbeans', discount_pct: 10, is_general: true, title: '10% Student Discount' }]) }];
  const plan = planEmail(PRO, favs, news, EXTRAS);
  assert.equal(plan.skip, null);
  assert.equal(plan.version, 'general');
  assert.deepEqual(plan.favourites.map((f) => f.storeName), ['ASOS', 'Argos']); // boosted first
  const email = render(plan);
  assert.deepEqual(sections(email.html), ['Your stores', 'Boosted today', 'Paying the most today', 'Strategy to try', 'Getting started tip', 'Student discounts']);
  assert.equal(email.subject, '1 of your stores got a boost — today\'s offers');
  assert.match(email.html, /Best cashback: <strong>3%<\/strong> on Quidco/);
  assert.match(email.html, /Best cashback: <strong>up to 75%<\/strong> on Quidco/);
  assert.match(email.html, /Boost: Rakuten: 4% → 12%/);
  assert.match(email.html, /href="https:\/\/snapgain\.uk\/playbook#barclaycard-avios"/);
  assert.match(email.html, /1 Avios per £1 spent/);
  assert.match(email.html, /Search the shop you buy from most\./);
  assert.match(email.html, /href="https:\/\/snapgain\.uk\/search"/);
  assert.match(email.html, /20% off food and drink · in store \(Student Beans\)/);
  for (const t of ['Turn off student emails', 'Turn off all emails', 'Settings']) assert.match(email.html, new RegExp(t));
  assert.doesNotMatch(email.html, /Turn off favourites emails/);
  assert.match(email.text, /PAYING THE MOST TODAY\n- VPN One/);
  assert.match(email.text, /Turn off all emails: https:\/\/x\/all/);
  // No link to Student Beans or UNiDAYS, no code.
  assert.doesNotMatch(email.html, /studentbeans\.com|myunidays\.com/);
});

test('2. subscriber without favourites: the general email, without "Your stores"', () => {
  for (const favs of [[], [FAV('Empty')]]) {
    const plan = planEmail({ ...PRO, is_student: false }, favs, [], EXTRAS);
    assert.equal(plan.version, 'general');
    const email = render(plan);
    assert.deepEqual(sections(email.html), ['Boosted today', 'Paying the most today', 'Strategy to try', 'Getting started tip']);
    assert.equal(email.subject, 'Boosted today: ASOS and 3 more');
    assert.match(email.html, /https:\/\/snapgain\.uk\/store\/|\/search\?q=ASOS/);
  }
  // The favourites section switched off: the rest still comes.
  assert.equal(planEmail({ ...PRO, favourites_on: false }, [ARGOS], [], EXTRAS).favourites.length, 0);
  assert.equal(planEmail({ ...PRO, favourites_on: false }, [ARGOS], [], EXTRAS).version, 'general');
});

test('3. "only my favourite stores" with favourites: their stores (and student) only', () => {
  const news = studentNews(
    [{ store_id: 'fm', store_name: 'Franco Manca', platform: 'studentbeans', discount_pct: 20, is_general: true, title: '20% off', first_seen_at: '2026-12-12T05:00:00Z' }],
    '2026-12-11T11:00:00Z'
  );
  const plan = planEmail({ ...PRO, scope: 'favourites' }, [ARGOS, ASOS_FAV], news, EXTRAS);
  assert.equal(plan.version, 'favourites');
  assert.deepEqual(plan.top, []);
  assert.deepEqual(plan.paying, []);
  assert.equal(plan.strategy, null);
  assert.equal(plan.tip, null);
  const email = render(plan);
  assert.deepEqual(sections(email.html), ['Your stores', 'Student discounts']);
  assert.equal(email.subject, '1 of your stores got a boost — today\'s offers');
  // Even if the extras are passed to the renderer, the favourites email has none.
  assert.deepEqual(sections(renderDailyEmail({ userName: null, ...plan, ...EXTRAS, appUrl: APP, links: LINKS }).html), ['Your stores', 'Student discounts']);
  // Without a boost.
  assert.equal(render(planEmail({ ...PRO, scope: 'favourites', student_on: false }, [ARGOS], [], EXTRAS)).subject, 'Today\'s offers on your favourite store');
});

test('4. "only my favourite stores" without favourites: the general email (owner\'s rule 4)', () => {
  for (const favs of [[], [FAV('Empty')]]) {
    const plan = planEmail({ ...PRO, scope: 'favourites', is_student: false }, favs, [], EXTRAS);
    assert.equal(plan.version, 'general');
    assert.deepEqual(sections(render(plan).html), ['Boosted today', 'Paying the most today', 'Strategy to try', 'Getting started tip']);
  }
});

// What the free email must never show in its store sections: a platform,
// a gift card, a route.
const HIDDEN = /Quidco|JamDoughnut|Rakuten|EverUp|Best cashback|Best gift card|gift card|Boost:/;

test('5. non-subscriber: store names and rates only, the strategy without its steps, the tip in full', () => {
  const plan = planEmail(FREE, [ARGOS, ASOS_FAV], [], EXTRAS);
  assert.equal(plan.skip, null);
  assert.equal(plan.version, 'free');
  const email = render(plan);
  assert.deepEqual(sections(email.html), ['Your stores', 'Boosted today', 'Paying the most today', 'Strategy to try', 'Getting started tip']);
  assert.equal(email.subject, '1 of your favourite stores got a boost today');
  const stores = between(email.html, 'Your stores', 'Strategy to try');
  assert.doesNotMatch(stores, HIDDEN);
  assert.match(stores, /ASOS BOOSTED TODAY 12% cashback/);
  assert.match(stores, /Argos 3% cashback/);
  assert.match(stores, /VPN One up to 75% cashback/);
  assert.match(stores, /Boots BOOSTED TODAY 20 Avios per £1/);
  assert.doesNotMatch(stores, /Gift Only/); // its only boost is a gift card
  assert.doesNotMatch(stores, /Currys BOOSTED TODAY 9%/);
  // Every store button goes to the free trial; no store page, no search.
  assert.equal(hrefs(email.html).some((h) => /\/store\/|\/search\?/.test(h)), false);
  assert.equal(email.html.match(/See the best route →/g).length, 2 + 3 + 2);
  assert.match(email.html, /href="https:\/\/snapgain\.uk\/pricing"/);
  // The strategy: name and when; no return figure; steps behind the trial.
  const strategy = between(email.html, 'Strategy to try', 'Getting started tip');
  assert.match(strategy, /Barclaycard Avios: 1 Avios per £1 on a Mastercard/);
  assert.match(strategy, /A Mastercard is accepted in more places than Amex\./);
  assert.doesNotMatch(strategy, /1 Avios per £1 spent/);
  assert.doesNotMatch(email.html, /\/playbook/);
  // The tip in full.
  assert.match(email.html, /Search the shop you buy from most\./);
  assert.doesNotMatch(email.html, /Student discounts/);
  const text = email.text.slice(0, email.text.indexOf('STRATEGY TO TRY'));
  assert.doesNotMatch(text, HIDDEN);
  assert.match(text, /- VPN One: up to 75% cashback/);
  for (const t of ['Turn off all emails', 'Start your free trial']) assert.match(email.html, new RegExp(t));
});

test('the free email: no favourites, favourites switched off, or "only my favourites"', () => {
  // No favourites: the general free email.
  const none = planEmail(FREE, [], [], EXTRAS);
  assert.equal(none.version, 'free');
  assert.equal(render(none).subject, 'Boosted today: ASOS and 2 more'); // Gift Only left out
  // Favourites section off: the rest still comes (the master switch decides).
  assert.deepEqual(sections(render(planEmail({ ...FREE, favourites_on: false }, [ARGOS], [], EXTRAS)).html), ['Boosted today', 'Paying the most today', 'Strategy to try', 'Getting started tip']);
  // Only my favourites: their stores only.
  const only = planEmail({ ...FREE, scope: 'favourites' }, [ARGOS], [], EXTRAS);
  assert.deepEqual(sections(render(only).html), ['Your stores']);
  assert.equal(render(only).subject, "Today's rates on your favourite stores");
  // Student offers are Pro content.
  assert.deepEqual(planEmail(FREE, [FAV('S', { student: { platform: 'UNiDAYS', pct: 10, isGeneral: true, title: '10% off', channel: 'online' } })], [], {}).skip, 'skipped_empty');
});

test('an empty email is never sent', () => {
  assert.equal(planEmail(PRO, [], [], {}).skip, 'skipped_empty');
  assert.equal(planEmail({ ...PRO, student_on: false }, [FAV('Empty')], []).skip, 'skipped_empty');
  assert.equal(planEmail({ ...PRO, favourites_on: false, student_on: false }, [ARGOS], [], {}).skip, 'skipped_empty');
  assert.deepEqual(orderFavourites([FAV('Empty')], false), []);
  // With only the tip, it goes.
  assert.equal(planEmail({ ...PRO, student_on: false }, [], [], { tip: TIP }).version, 'general');
  assert.equal(render(planEmail(FREE, [], [], { tip: TIP })).subject, "Today's tip: Start with a store you already use");
});

test('without the student section (not a student, or switched off)', () => {
  const favs = [FAV('Argos', { cashback: { platform: 'Quidco', rate: 3, text: '3%' }, student: { platform: 'Student Beans', pct: 10, isGeneral: true, title: '10% off', channel: 'online' } })];
  const notStudent = planEmail({ ...PRO, is_student: false }, favs, [], EXTRAS);
  assert.deepEqual(notStudent.studentFavourites, []);
  const email = render(notStudent, null);
  assert.doesNotMatch(email.html, /Student discounts|Turn off student emails/);
  assert.deepEqual(planEmail({ ...PRO, student_on: false }, favs, [], EXTRAS).studentFavourites, []);
});

test('student news: new or higher since the last email, never the 11/12 batch, max 10, highest first', () => {
  const since = '2026-12-12T11:00:00Z';
  const rows = [
    { store_id: 'old', store_name: 'Old batch', platform: 'studentbeans', discount_pct: 50, first_seen_at: null, discount_changed_at: null }, // 11/12 batch
    { store_id: 'new', store_name: 'New Shop', platform: 'unidays', discount_pct: 15, first_seen_at: '2026-12-13T04:30:00Z' },
    { store_id: 'up', store_name: 'Went Up', platform: 'studentbeans', discount_pct: 25, previous_discount_pct: 10, discount_changed_at: '2026-12-13T04:31:00Z' },
    { store_id: 'down', store_name: 'Went Down', platform: 'studentbeans', discount_pct: 5, previous_discount_pct: 10, discount_changed_at: '2026-12-13T04:31:00Z' },
    { store_id: 'before', store_name: 'Before', platform: 'studentbeans', discount_pct: 30, first_seen_at: '2026-12-12T09:00:00Z' },
    { store_id: 'fav', store_name: 'Favourite', platform: 'studentbeans', discount_pct: 40, first_seen_at: '2026-12-13T04:30:00Z' },
  ];
  const news = studentNews(rows, since, new Set(['fav']));
  assert.deepEqual(news.map((x) => x.storeName), ['Went Up', 'New Shop']);
  const many = Array.from({ length: 15 }, (_, i) => ({ store_id: `s${i}`, store_name: `S${i}`, platform: 'unidays', discount_pct: i + 1, first_seen_at: '2026-12-13T05:00:00Z' }));
  assert.equal(studentNews(many, since).length, 10);
  assert.equal(studentNews(many, since)[0].offer.pct, 15);
});

test('a non-general student offer is shown as it is, never as a calculation', () => {
  const o = studentForEmail([{ platform: 'studentbeans', discount_pct: 20, is_general: false, title: '20% off mains', channel: 'instore', ends_at: '2027-01-31T23:59:00Z' }]);
  assert.equal(studentLine(o), '20% off mains · in store · until 31 Jan 2027 (Student Beans)');
  assert.equal(studentLine(studentForEmail([{ platform: 'unidays', discount_pct: null, discount_gbp: 5, is_general: false, title: '£5 off over £40' }])), '£5 off over £40 · online (UNiDAYS)');
});

test('switch-off token: valid for its user and section only', async () => {
  const t = await signUnsubscribe(SECRET, UID, 'student');
  assert.equal(await verifyUnsubscribe(SECRET, UID, 'student', t), true);
  assert.equal(await verifyUnsubscribe(SECRET, UID, 'all', t), false);
  assert.equal(await verifyUnsubscribe(SECRET, '0a1b2c3d-1111-4222-8333-444455556667', 'student', t), false);
  assert.equal(await verifyUnsubscribe('other-secret', UID, 'student', t), false);
  assert.equal(await verifyUnsubscribe(SECRET, UID, 'student', t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A')), false);
  assert.equal(await verifyUnsubscribe(SECRET, 'not-a-uuid', 'student', t), false);
  assert.equal(await verifyUnsubscribe(SECRET, UID, 'everything', t), false);
  assert.equal(await verifyUnsubscribe('', UID, 'student', t), false);
  assert.match(await unsubscribeQuery(SECRET, UID, 'all'), new RegExp(`^u=${UID}&s=all&t=[A-Za-z0-9_-]{40,}$`));
  await assert.rejects(signUnsubscribe('', UID, 'all'));
  assert.deepEqual(prefsOff('student'), { student_email_enabled: false });
  assert.deepEqual(prefsOff('favourites'), { favourites_email_enabled: false, boost_email_enabled: false });
  // 0066: "Turn off all emails" turns the master switch off.
  assert.deepEqual(prefsOff('all'), {
    daily_email_enabled: false,
    favourites_email_enabled: false,
    boost_email_enabled: false,
    student_email_enabled: false,
    rate_alert_email_enabled: false,
  });
});

test('the email escapes what it shows', () => {
  const plan = planEmail({ ...PRO, student_on: false }, [FAV('<b>Shop</b>', { cashback: { platform: 'Quidco', rate: 3, text: '3%' } })], [], {
    tip: { day: 1, title: '<i>Tip</i>', body: '<img src=x>', link: 'javascript:alert(1)' },
    strategy: { slug: 'a"b', title: '<u>S</u>', when: '<s>', label: null },
  });
  const email = renderDailyEmail({ userName: '<script>', ...plan, appUrl: 'https://snapgain.uk', links: LINKS });
  assert.doesNotMatch(email.html, /<script>|<b>Shop<\/b>|<i>Tip|<img src=x|<u>S|javascript:|playbook#a"/);
});
