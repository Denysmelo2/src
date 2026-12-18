// Rate alerts (handover 18/12/2026 (d)): the firing rule, who gets an
// email, the subscriber and free versions, and the per-alert switch-off
// link. Node 22.18+ runs the .ts files directly (type stripping).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, planAlerts, renderAlertEmail, subjectFor, todayFor } from '../supabase/functions/rate-alerts/alerts.ts';
import { signUnsubscribe, verifyUnsubscribe, unsubscribeQuery, isSection, alertIdOf, alertSection, prefsOff } from '../supabase/functions/_shared/emailToken.ts';

const SECRET = 'test-secret-not-real';
const U1 = '0a1b2c3d-1111-4222-8333-444455556666';
const U2 = '0a1b2c3d-1111-4222-8333-444455556667';
const A1 = '9a1b2c3d-1111-4222-8333-444455556661';
const A2 = '9a1b2c3d-1111-4222-8333-444455556662';
const A3 = '9a1b2c3d-1111-4222-8333-444455556663';
const BOOTS = 'b0000000-0000-4000-8000-000000000001';
const ARGOS = 'b0000000-0000-4000-8000-000000000002';

const alert = (o) => ({
  id: A1,
  user_id: U1,
  email: 'someone@example.test',
  name: 'Sam',
  can_see_pro: true,
  emails_on: true,
  store_id: BOOTS,
  store_name: 'Boots',
  store_slug: 'boots',
  kind: 'pct',
  threshold: 8,
  is_above: false,
  created_at: '2026-12-18T10:00:00Z',
  ...o,
});
const RATES = [
  { store_id: BOOTS, best_pct: '10', pct_platform: 'nx rewards', pct_offer_table: 'cashback', pct_up_to: false, best_avios: '6' },
  { store_id: ARGOS, best_pct: 18, pct_platform: 'jamdoughnut', pct_offer_table: 'gift_card', pct_up_to: false, best_avios: null },
];
const LINKS = { manage: 'https://x/alerts', all: 'https://x/all', alertOff: { [A1]: 'https://x/off-a1', [A2]: 'https://x/off-a2' } };

test('firing rule: below → above emails once; above → above is quiet; above → below → above emails again', () => {
  // Day 1: 6% (below), day 2: 10% (above), day 3: 11% (still above), day 4: 7% (below), day 5: 9% (above).
  let isAbove = false;
  const out = [];
  for (const rate of [6, 10, 11, 7, 9]) {
    const d = decide(8, isAbove, rate);
    out.push(d);
    if (d === 'fire') isAbove = true;
    if (d === 'rearm') isAbove = false;
  }
  assert.deepEqual(out, ['below', 'fire', 'still_above', 'rearm', 'fire']);
  assert.equal(decide(8, false, 8), 'fire'); // "8% or more"
  assert.equal(decide(8, true, null), 'no_rate'); // a missed scrape changes nothing
  assert.equal(decide(8, false, null), 'no_rate');
});

test('today\'s rate by kind: best % or Avios per £1', () => {
  assert.deepEqual(todayFor('pct', RATES[0]), { rate: 10, upTo: false, platform: 'NX Rewards', offerTable: 'cashback' });
  assert.deepEqual(todayFor('avios', RATES[0]), { rate: 6, upTo: false, platform: 'Avios eStore', offerTable: 'points' });
  assert.equal(todayFor('avios', RATES[1]), null);
  assert.equal(todayFor('pct', undefined), null);
});

test('plan: one email per person with every alert that went off; re-arm the ones below', () => {
  const rows = [
    alert({}), // Boots 10% ≥ 8: fires
    alert({ id: A2, store_id: ARGOS, store_name: 'Argos', store_slug: 'argos', threshold: 15, created_at: '2026-12-18T11:00:00Z' }), // 18% ≥ 15: fires
    alert({ id: A3, kind: 'avios', threshold: 7, is_above: true, created_at: '2026-12-18T12:00:00Z' }), // 6 < 7, was above: re-arm
  ];
  const p = planAlerts(rows, RATES);
  assert.equal(p.emails.length, 1);
  assert.deepEqual(p.emails[0].fired.map((f) => [f.storeName, f.today.rate, f.threshold]), [['Boots', 10, 8], ['Argos', 18, 15]]);
  assert.equal(p.emails[0].version, 'pro');
  assert.deepEqual(p.rearm, [A3]);
});

test('plan: already above stays quiet; emails off changes nothing; a free account counts its oldest alert only', () => {
  assert.equal(planAlerts([alert({ is_above: true })], RATES).emails.length, 0);
  const off = planAlerts([alert({ emails_on: false }), alert({ id: A3, emails_on: false, kind: 'avios', threshold: 7, is_above: true })], RATES);
  assert.deepEqual([off.emails.length, off.rearm.length, off.emailsOff], [0, 0, 2]);
  const free = planAlerts(
    [
      alert({ user_id: U2, can_see_pro: false, id: A2, store_id: ARGOS, store_name: 'Argos', threshold: 15, created_at: '2026-12-18T11:00:00Z' }),
      alert({ user_id: U2, can_see_pro: false }), // the oldest
    ],
    RATES
  );
  assert.deepEqual(free.emails.map((e) => [e.version, e.fired.map((f) => f.storeName)]), [['free', ['Boots']]]);
  assert.equal(free.notCounted, 1);
});

test('subject: one alert names the store, the rate and the level; more than one counts them', () => {
  const one = planAlerts([alert({})], RATES).emails[0].fired;
  assert.equal(subjectFor(one), 'Boots is paying 10% today (your alert: 8%)');
  const avios = planAlerts([alert({ kind: 'avios', threshold: 5 })], RATES).emails[0].fired;
  assert.equal(subjectFor(avios), 'Boots is paying 6 Avios per £1 today (your alert: 5 Avios per £1)');
  const upTo = planAlerts([alert({})], [{ ...RATES[0], pct_up_to: true }]).emails[0].fired;
  assert.equal(subjectFor(upTo), 'Boots is paying up to 10% today (your alert: 8%)');
  const three = [...one, ...one, ...one];
  assert.equal(subjectFor(three), '3 of your rate alerts went off today');
});

test('subscriber email: platform, the store page and the switch-off links', () => {
  const fired = planAlerts([alert({}), alert({ id: A2, store_id: ARGOS, store_name: 'Argos', store_slug: 'argos', threshold: 15 })], RATES).emails[0].fired;
  const e = renderAlertEmail({ userName: 'Sam', version: 'pro', fired, appUrl: 'https://snapgain.uk', links: LINKS });
  assert.match(e.html, /cashback on NX Rewards/);
  assert.match(e.html, /off gift cards on JamDoughnut/);
  assert.match(e.html, /See the best route/);
  assert.match(e.html, /https:\/\/snapgain\.uk\/store\/boots\?from=rate_alert/);
  assert.match(e.html, /https:\/\/x\/off-a1/);
  assert.match(e.html, /https:\/\/x\/off-a2/);
  assert.match(e.html, /Manage your alerts/);
  assert.match(e.html, /Turn off all emails/);
  assert.match(e.text, /Boots: today 10% cashback on NX Rewards \(your alert: 8% or more\)/);
});

test('free email: store, rate and level only; no platform, no route; the trial button', () => {
  const fired = planAlerts([alert({ can_see_pro: false })], RATES).emails[0].fired;
  const e = renderAlertEmail({ userName: null, version: 'free', fired, appUrl: 'https://snapgain.uk', links: LINKS });
  assert.doesNotMatch(e.html, /NX Rewards|cashback on|\/store\/boots/);
  assert.doesNotMatch(e.text, /NX Rewards|cashback on|\/store\/boots/);
  assert.match(e.html, /Today: <strong>10%<\/strong>/);
  assert.match(e.html, /Your alert: 8% or more/);
  assert.match(e.html, /Start your free trial to see the best route/);
  assert.match(e.html, /\/pricing\?from=rate_alert/);
  assert.match(e.html, /https:\/\/x\/off-a1/);
});

test('names are escaped', () => {
  const fired = planAlerts([alert({ store_name: '<b>Boots</b>' })], RATES).emails[0].fired;
  const e = renderAlertEmail({ userName: '<i>x</i>', version: 'pro', fired, appUrl: 'https://snapgain.uk', links: LINKS });
  assert.doesNotMatch(e.html, /<b>Boots<\/b>|<i>x<\/i>/);
});

test('"Turn off this alert" token: one alert, one user', async () => {
  const s = alertSection(A1);
  assert.equal(s, `alert:${A1}`);
  assert.equal(isSection(s), true);
  assert.equal(alertIdOf(s), A1);
  assert.equal(isSection('alert:nope'), false);
  const t = await signUnsubscribe(SECRET, U1, s);
  assert.equal(await verifyUnsubscribe(SECRET, U1, s, t), true);
  assert.equal(await verifyUnsubscribe(SECRET, U1, alertSection(A2), t), false);
  assert.equal(await verifyUnsubscribe(SECRET, U2, s, t), false);
  assert.equal(await verifyUnsubscribe(SECRET, U1, 'all', t), false);
  assert.match(await unsubscribeQuery(SECRET, U1, s), new RegExp(`^u=${U1}&s=alert:${A1}&t=[A-Za-z0-9_-]{40,}$`));
  assert.deepEqual(prefsOff(s), {}); // the function switches the alert off, not a preference
});
