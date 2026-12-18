// Push notifications (handover 18/12/2026 (e); src 0070): the boost notice
// (one store, several, subscriber and free), one a day, where each run
// starts, the rate-alert notice, and what happens to a device after a
// send (404/410 and 5 failures remove it). Node runs the .ts directly.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestBoosts, boostNotice, canSendToday, sinceFor, testNotice } from '../supabase/functions/push-notify/notify.ts';
import { afterSend, deviceName, MAX_FAILS } from '../supabase/functions/_shared/pushRules.ts';
import { alertNotice, planAlerts } from '../supabase/functions/rate-alerts/alerts.ts';

const BOOTS = 'b0000000-0000-4000-8000-000000000001';
const ARGOS = 'b0000000-0000-4000-8000-000000000002';
const CURRYS = 'b0000000-0000-4000-8000-000000000003';
const ASOS = 'b0000000-0000-4000-8000-000000000004';
const NOT_FAV = 'b0000000-0000-4000-8000-000000000009';
const STORES = new Map([
  [BOOTS, { id: BOOTS, name: 'Boots', slug: 'boots' }],
  [ARGOS, { id: ARGOS, name: 'Argos', slug: 'argos' }],
  [CURRYS, { id: CURRYS, name: 'Currys', slug: null }],
  [ASOS, { id: ASOS, name: 'ASOS', slug: 'asos' }],
  [NOT_FAV, { id: NOT_FAV, name: 'Elsewhere', slug: 'elsewhere' }],
]);
const SINCE = '2026-12-17T07:05:00Z';
const ev = (o) => ({
  store_id: BOOTS,
  platform: 'quidco',
  offer_table: 'cashback',
  event: 'entered_boost',
  old_rate: 6,
  new_rate: 12,
  detected_at: '2026-12-18T03:10:00Z',
  ...o,
});

test('one boosted favourite: "Boots is boosted: 12% on Quidco (was 6%)"; free leaves the platform out', () => {
  const boosts = bestBoosts([ev({})], STORES, new Set([BOOTS]), SINCE);
  assert.deepEqual(boostNotice(boosts, 'pro'), {
    title: 'Boots is boosted: 12% on Quidco (was 6%)',
    body: 'Tap to see the best route.',
    url: '/store/boots?from=push',
    tag: 'boost',
  });
  const free = boostNotice(boosts, 'free');
  assert.equal(free.title, 'Boots is boosted: 12% (was 6%)');
  assert.equal(free.body, 'Tap to see the store.');
  assert.ok(!/quidco/i.test(JSON.stringify(free)));
});

test('the best boost per store: % before Avios, then the highest; only favourites, retired and old events out', () => {
  const events = [
    ev({ platform: 'British Airways Avios', offer_table: 'points', old_rate: 2, new_rate: 15 }),
    ev({ platform: 'rakuten', event: 'rate_up', old_rate: 8, new_rate: 9 }),
    ev({}), // Quidco 12%: the best for Boots
    ev({ platform: 'topcashback', new_rate: 30 }), // retired
    ev({ platform: 'cheddar', new_rate: 25 }), // retired
    ev({ event: 'left_boost', new_rate: 40 }),
    ev({ event: 'rate_down', new_rate: 40 }),
    ev({ store_id: ARGOS, platform: 'jamdoughnut', offer_table: 'gift_card', new_rate: 8, old_rate: 5, detected_at: '2026-12-17T06:00:00Z' }), // before since
    ev({ store_id: NOT_FAV, new_rate: 50 }), // not a favourite
  ];
  const boosts = bestBoosts(events, STORES, new Set([BOOTS, ARGOS]), SINCE);
  assert.deepEqual(boosts.map((b) => [b.storeName, b.platform, b.rate, b.was]), [['Boots', 'Quidco', 12, 6]]);
});

test('several favourites: "3 of your favourites are boosted today", opens /alerts; an Avios boost reads per £1', () => {
  const events = [
    ev({}),
    ev({ store_id: ARGOS, platform: 'jamdoughnut', offer_table: 'gift_card', new_rate: 8, old_rate: null }),
    ev({ store_id: CURRYS, platform: 'British Airways Avios', offer_table: 'points', new_rate: 5, old_rate: 2 }),
  ];
  const boosts = bestBoosts(events, STORES, new Set([BOOTS, ARGOS, CURRYS]), SINCE);
  const pro = boostNotice(boosts, 'pro');
  assert.equal(pro.title, '3 of your favourites are boosted today');
  assert.equal(pro.body, 'Boots 12% on Quidco, Argos 8% on JamDoughnut, Currys 5 Avios per £1 on Avios eStore.');
  assert.equal(pro.url, '/alerts?from=push');
  const free = boostNotice(boosts, 'free');
  assert.equal(free.body, 'Boots 12%, Argos 8%, Currys 5 Avios per £1.');
  // A store with no slug opens by id; "was" only when it was lower.
  const one = boostNotice(bestBoosts([ev({ store_id: CURRYS, old_rate: 20 })], STORES, new Set([CURRYS]), SINCE), 'pro');
  assert.equal(one.title, 'Currys is boosted: 12% on Quidco');
  assert.equal(one.url, `/store/${CURRYS}?from=push`);
});

test('more than three stores: the first three and "and N more"', () => {
  const events = [BOOTS, ARGOS, CURRYS, ASOS].map((id, i) => ev({ store_id: id, new_rate: 20 - i }));
  const n = boostNotice(bestBoosts(events, STORES, new Set([BOOTS, ARGOS, CURRYS, ASOS]), SINCE), 'free');
  assert.equal(n.title, '4 of your favourites are boosted today');
  assert.equal(n.body, 'Boots 20%, Argos 19%, Currys 18% and 1 more.');
  assert.equal(boostNotice([], 'pro'), null);
});

test('one boost notice a day; each run starts at the last notice, at most 48 hours back', () => {
  const now = Date.parse('2026-12-18T08:05:00Z');
  assert.equal(canSendToday(null, now), true);
  assert.equal(canSendToday('2026-12-17T08:05:30Z', now), true); // yesterday's run
  assert.equal(canSendToday('2026-12-18T07:00:00Z', now), false); // already today
  assert.equal(sinceFor(null, now), '2026-12-17T08:05:00.000Z');
  assert.equal(sinceFor('2026-12-17T08:05:30Z', now), '2026-12-17T08:05:30.000Z');
  assert.equal(sinceFor('2026-12-01T08:05:00Z', now), '2026-12-16T08:05:00.000Z');
});

test('after a send: 2xx keeps the device; 404/410 remove it; other errors count, the 5th removes it', () => {
  assert.equal(afterSend(201, 3), 'ok');
  assert.equal(afterSend(410, 0), 'remove');
  assert.equal(afterSend(404, 0), 'remove');
  assert.equal(afterSend(500, 0), 'count');
  assert.equal(afterSend(null, 1), 'count'); // network error
  assert.equal(MAX_FAILS, 5);
  assert.equal(afterSend(429, 3), 'count');
  assert.equal(afterSend(429, 4), 'remove');
});

test('device names for the list', () => {
  assert.equal(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15'), 'iPhone');
  assert.equal(deviceName('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120'), 'Android');
  assert.equal(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120'), 'Computer');
  assert.equal(deviceName(null), 'Computer');
});

test('rate alert push: the email subject as the title; free has no platform; several open /alerts', () => {
  const rows = [
    { id: 'a1', user_id: 'u1', email: 'x@example.test', name: null, can_see_pro: true, emails_on: true, store_id: BOOTS, store_name: 'Boots', store_slug: 'boots', kind: 'pct', threshold: 8, is_above: false, created_at: '2026-12-18T10:00:00Z' },
  ];
  const rates = [{ store_id: BOOTS, best_pct: 10, pct_platform: 'quidco', pct_offer_table: 'cashback', pct_up_to: false, best_avios: null }];
  const fired = planAlerts(rows, rates).emails[0].fired;
  assert.deepEqual(alertNotice(fired, 'pro'), {
    title: 'Boots is paying 10% today (your alert: 8%)',
    body: '10% cashback on Quidco. Tap to see the best route.',
    url: '/store/boots?from=push_rate_alert',
    tag: 'rate-alert',
  });
  const free = alertNotice(fired, 'free');
  assert.equal(free.title, 'Boots is paying 10% today (your alert: 8%)');
  assert.ok(!/quidco/i.test(JSON.stringify(free)));
  const two = alertNotice([...fired, { ...fired[0], storeName: 'Argos' }], 'pro');
  assert.equal(two.title, '2 of your rate alerts went off today');
  assert.equal(two.body, 'Boots 10%, Argos 10%.');
  assert.equal(two.url, '/alerts?from=push_rate_alert#rate-alerts');
  assert.equal(alertNotice([], 'pro'), null);
});

test('the test notice opens /alerts', () => {
  assert.equal(testNotice().url, '/alerts?from=push_test');
});

test('each test notice has its own tag, so two tests are two notices', () => {
  const a = testNotice(1766090000000);
  const b = testNotice(1766090005000);
  assert.equal(a.tag, 'test-1766090000000');
  assert.notEqual(a.tag, b.tag);
  assert.match(testNotice().tag, /^test-\d+$/);
});
