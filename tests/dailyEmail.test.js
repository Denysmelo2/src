// The daily email (handover 11/12/2026 (c)): its content, when it is not
// sent, the switch-off links, the paywall and the student news.
// Node 22.18+ runs the .ts files directly (type stripping).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bestCashback, bestGiftCard, boostLine, studentForEmail, studentLine, studentNews, planEmail, renderDailyEmail, orderFavourites, topBoosts,
} from '../supabase/functions/daily-boost-digest/digest.ts';
import { signUnsubscribe, verifyUnsubscribe, unsubscribeQuery, prefsOff } from '../supabase/functions/_shared/emailToken.ts';

const SECRET = 'test-secret-not-real';
const UID = '0a1b2c3d-1111-4222-8333-444455556666';
const LINKS = { favourites: 'https://x/fav', student: 'https://x/stu', all: 'https://x/all', settings: 'https://x/settings' };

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
  assert.equal(boostLine({ platform: 'quidco', event: 'rate_up', old_rate: 4, new_rate: 6 }), 'Quidco: 4% → 6%');
});

test('the email with favourites and the student section', () => {
  const favs = [
    FAV('Argos', { cashback: { platform: 'Quidco', rate: 3, text: '3%' } }),
    FAV('ASOS', { boosts: ['Quidco: 4% → 8%'], giftCard: { platform: 'EverUp', pct: 5, text: '5%' }, student: studentForEmail([{ platform: 'studentbeans', discount_pct: 10, is_general: true, title: '10% Student Discount' }]) }),
  ];
  const news = studentNews(
    [{ store_id: 'fm', store_name: 'Franco Manca', platform: 'studentbeans', discount_pct: 20, is_general: true, title: '20% off food and drink', channel: 'instore', first_seen_at: '2026-12-12T05:00:00Z' }],
    '2026-12-11T11:00:00Z'
  );
  const plan = planEmail(PRO, favs, news);
  assert.equal(plan.skip, null);
  assert.deepEqual(plan.favourites.map((f) => f.storeName), ['ASOS', 'Argos']); // boosted first
  const email = renderDailyEmail({ userName: 'Sam', ...plan, appUrl: 'https://snapgain.uk', links: LINKS });
  assert.match(email.subject, /1 of your stores got a boost/);
  assert.match(email.html, /Your favourite stores/);
  assert.match(email.html, /Best cashback: <strong>3%<\/strong> on Quidco/);
  assert.match(email.html, /Student discounts/);
  assert.match(email.html, /20% off food and drink · in store \(Student Beans\)/);
  for (const t of ['Turn off favourites emails', 'Turn off student emails', 'Turn off all emails']) assert.match(email.html, new RegExp(t));
  assert.match(email.text, /Turn off all emails: https:\/\/x\/all/);
  // No link to Student Beans or UNiDAYS, no code.
  assert.doesNotMatch(email.html, /studentbeans\.com|myunidays\.com/);
});

test('without the student section (not a student, or switched off)', () => {
  const favs = [FAV('Argos', { cashback: { platform: 'Quidco', rate: 3, text: '3%' }, student: { platform: 'Student Beans', pct: 10, isGeneral: true, title: '10% off', channel: 'online' } })];
  const notStudent = planEmail({ ...PRO, is_student: false }, favs, []);
  assert.deepEqual(notStudent.studentFavourites, []);
  const email = renderDailyEmail({ userName: null, ...notStudent, appUrl: 'https://snapgain.uk', links: LINKS });
  assert.doesNotMatch(email.html, /Student discounts|Turn off student emails/);
  assert.deepEqual(planEmail({ ...PRO, student_on: false }, favs, []).studentFavourites, []);
});

test('an empty email is never sent', () => {
  assert.equal(planEmail(PRO, [], []).skip, 'skipped_empty');
  // Favourites with nothing to say.
  assert.equal(planEmail({ ...PRO, student_on: false }, [FAV('Empty')], []).skip, 'skipped_empty');
  // Favourites switched off and no student news.
  assert.equal(planEmail({ ...PRO, favourites_on: false }, [FAV('A', { cashback: { platform: 'Quidco', rate: 3, text: '3%' } })], []).skip, 'skipped_empty');
  assert.deepEqual(orderFavourites([FAV('Empty')], false), []);
});

// Handover 17/12 part A: everyone gets the email; non-subscribers a free
// version that shows nothing the site hides from them.
const FREE = { ...PRO, can_see_pro: false };
const TOP_ROWS = [
  { store_id: 'c', store_name: 'Currys', platform: 'quidco', offer_table: 'cashback', event: 'rate_up', old_rate: 2, new_rate: 6 },
  { store_id: 'c', store_name: 'Currys', platform: 'jamdoughnut', offer_table: 'gift_card', event: 'entered_boost', old_rate: null, new_rate: 9 },
  { store_id: 'a', store_name: 'ASOS', platform: 'rakuten', offer_table: 'cashback', event: 'rate_up', old_rate: 4, new_rate: 12 },
  { store_id: 'b', store_name: 'Boots', platform: 'avios', offer_table: 'points', event: 'rate_up', old_rate: 2, new_rate: 20 },
  { store_id: 't', store_name: 'Retired', platform: 'topcashback', offer_table: 'cashback', event: 'rate_up', old_rate: 1, new_rate: 50 },
  { store_id: 'z', store_name: 'No rate', platform: 'quidco', offer_table: 'cashback', event: 'entered_boost', old_rate: null, new_rate: null },
];
// What the free email must never show: a rate, a platform, a store page.
const SECRETS = /%|Quidco|JamDoughnut|Rakuten|Avios|Best cashback|Best gift card/;
const visible = (html) => html.replace(/<[^>]*>/g, ' ');
const hrefs = (html) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);

test('top boosts: one entry per store, percentages first by rate, then Avios; retired and rateless out; max', () => {
  const top = topBoosts(TOP_ROWS);
  assert.deepEqual(top.map((t) => t.storeName), ['ASOS', 'Currys', 'Boots']);
  assert.deepEqual(top[1].boosts, ['Quidco: 2% → 6%', 'JamDoughnut: now boosted (9%)']);
  assert.deepEqual(top[2].boosts, ['Avios: 2 Avios/£ → 20 Avios/£']);
  assert.equal(topBoosts(TOP_ROWS, 2).length, 2);
  assert.deepEqual(topBoosts([]), []);
});

test('free version: the favourites that got a boost, by name only; nothing the site hides', () => {
  const favs = [
    FAV('Argos', { cashback: { platform: 'Quidco', rate: 3, text: '3%' } }),
    FAV('ASOS', { boosts: ['Rakuten: 4% → 12%'], cashback: { platform: 'Rakuten', rate: 12, text: '12%' }, giftCard: { platform: 'JamDoughnut', pct: 5, text: '5%' } }),
  ];
  const plan = planEmail(FREE, favs, [], topBoosts(TOP_ROWS));
  assert.equal(plan.skip, null);
  assert.equal(plan.version, 'free');
  assert.equal(plan.freeFromFavourites, true);
  assert.deepEqual(plan.free, [{ storeName: 'ASOS' }]);
  const email = renderDailyEmail({ userName: 'Sam', ...plan, appUrl: 'https://snapgain.uk', links: LINKS });
  assert.equal(email.subject, '1 of your favourite stores got a boost today');
  assert.match(email.html, /ASOS/);
  assert.doesNotMatch(email.html, /Argos/); // no boost, nothing to say
  assert.match(email.html, /Start your free trial or upgrade to see the best route for each store/);
  assert.match(email.html, /href="https:\/\/snapgain\.uk\/pricing"/);
  assert.doesNotMatch(visible(email.html), SECRETS);
  assert.doesNotMatch(email.text, SECRETS);
  assert.equal(hrefs(email.html).some((h) => /\/store\/|\/search/.test(h)), false);
  for (const t of ['Turn off these emails', 'Turn off all emails']) assert.match(email.html, new RegExp(t));
  assert.doesNotMatch(email.html, /Student discounts/);
});

test('free version without a boosted favourite: today\'s top boosts, by name only', () => {
  const plan = planEmail(FREE, [FAV('Argos', { cashback: { platform: 'Quidco', rate: 3, text: '3%' } })], [], topBoosts(TOP_ROWS));
  assert.equal(plan.version, 'free');
  assert.equal(plan.freeFromFavourites, false);
  assert.deepEqual(plan.free.map((f) => f.storeName), ['ASOS', 'Currys', 'Boots']);
  const email = renderDailyEmail({ userName: null, ...plan, appUrl: 'https://snapgain.uk', links: LINKS });
  assert.equal(email.subject, "Today's top boosts: 3 stores");
  assert.doesNotMatch(visible(email.html), SECRETS);
  assert.doesNotMatch(email.text, SECRETS);
  assert.equal(hrefs(email.html).some((h) => /\/store\/|\/search/.test(h)), false);
  // Nothing anywhere on the site today: no email.
  assert.equal(planEmail(FREE, [], [], []).skip, 'skipped_empty');
  // Only the student section on: the student offers are Pro content.
  assert.equal(planEmail({ ...FREE, favourites_on: false }, [], [], topBoosts(TOP_ROWS)).skip, 'skipped_not_premium');
});

test('subscriber with nothing in their favourites: today\'s top boosts, with rates and store pages', () => {
  const top = topBoosts(TOP_ROWS);
  for (const favs of [[], [FAV('Empty')]]) {
    const plan = planEmail({ ...PRO, student_on: false }, favs, [], top);
    assert.equal(plan.version, 'top');
    const email = renderDailyEmail({ userName: 'Sam', ...plan, appUrl: 'https://snapgain.uk', links: LINKS });
    assert.equal(email.subject, "Today's top boosts: 3 stores");
    assert.match(email.html, /Boost: Rakuten: 4% → 12%/);
    assert.match(email.html, /https:\/\/snapgain\.uk\/store\/|\/search\?q=ASOS/);
    assert.match(email.html, /Turn off favourites emails/);
  }
  // Favourites switched off: their choice is kept, no top boosts.
  assert.equal(planEmail({ ...PRO, favourites_on: false, student_on: false }, [], [], top).skip, 'skipped_empty');
  // Favourites with something to say: the usual email.
  assert.equal(planEmail(PRO, [FAV('Argos', { cashback: { platform: 'Quidco', rate: 3, text: '3%' } })], [], top).version, 'favourites');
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
  assert.deepEqual(prefsOff('all'), { favourites_email_enabled: false, boost_email_enabled: false, student_email_enabled: false });
});

test('the email escapes what it shows', () => {
  const plan = planEmail({ ...PRO, student_on: false }, [FAV('<b>Shop</b>', { cashback: { platform: 'Quidco', rate: 3, text: '3%' } })], []);
  const email = renderDailyEmail({ userName: '<script>', ...plan, appUrl: 'https://snapgain.uk', links: LINKS });
  assert.doesNotMatch(email.html, /<script>|<b>Shop<\/b>/);
});
