// Rate alerts on the site (handover 18/12/2026 (d)): the suggested level
// (best seen in 90 days), the level check, how alerts read, and the limit
// messages (1 free, 20 subscriber).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/aliasLoader.mjs', import.meta.url);
const { groupSeries } = await import('../src/lib/rateHistory.js');
const { suggestedLevels, parseLevel, levelText, todayText, limitInfo, lastAlertText, FREE_LIMIT, PRO_LIMIT } = await import('../src/lib/rateAlerts.js');

const TODAY = '2026-12-18';
const ROWS = [
  { day: '2026-12-18', offer_table: 'cashback', platform: 'quidco', unit: 'pct', rate: 6, boosts: 0 },
  { day: '2026-11-28', offer_table: 'cashback', platform: 'quidco', unit: 'pct', rate: 15, boosts: 1 },
  { day: '2026-07-01', offer_table: 'cashback', platform: 'quidco', unit: 'pct', rate: 20, boosts: 1 }, // older than 90 days
  { day: '2026-12-10', offer_table: 'gift_card', platform: 'jamdoughnut', unit: 'pct', rate: 4.5, boosts: 0 },
  { day: '2026-12-01', offer_table: 'points', platform: 'British Airways Avios', unit: 'points', rate: 8, boosts: 0 },
];

test('suggested level: the best seen in the last 90 days, % and Avios', () => {
  assert.deepEqual(suggestedLevels(groupSeries(ROWS), TODAY), { pct: 15, avios: 8 });
  assert.deepEqual(suggestedLevels(groupSeries(ROWS.slice(0, 1)), TODAY), { pct: 6, avios: null });
  assert.deepEqual(suggestedLevels([], TODAY), { pct: null, avios: null });
});

test('the level typed in the form', () => {
  assert.deepEqual(parseLevel('pct', '8'), { value: 8 });
  assert.deepEqual(parseLevel('pct', ' 7,5% '), { value: 7.5 });
  assert.equal(parseLevel('pct', '').error, 'Enter a number.');
  assert.equal(parseLevel('pct', '0').error, 'Enter a number above 0.');
  assert.equal(parseLevel('pct', 'abc').error, 'Enter a number above 0.');
  assert.match(parseLevel('pct', '120').error, /above 100%/);
  assert.deepEqual(parseLevel('avios', '12'), { value: 12 });
  assert.match(parseLevel('avios', '5000').error, /1,000/);
});

test('how an alert reads', () => {
  assert.equal(levelText('pct', 8), '8%');
  assert.equal(levelText('avios', '6'), '6 Avios per £1');
  assert.equal(todayText({ kind: 'pct', today_rate: 10, today_up_to: true }), 'up to 10%');
  assert.equal(todayText({ kind: 'avios', today_rate: '6' }), '6 Avios per £1');
  assert.equal(todayText({ kind: 'pct', today_rate: null }), 'No rate today');
  assert.equal(lastAlertText('2026-12-18T06:30:00Z'), 'Last alert: 18 Dec');
  assert.equal(lastAlertText(null), null);
});

test('limits: 1 free (with the trial), 20 subscriber (message only)', () => {
  assert.equal(FREE_LIMIT, 1);
  assert.equal(PRO_LIMIT, 20);
  assert.deepEqual(limitInfo({ count: 1, isPro: false }), {
    text: 'Free accounts have 1 rate alert. Start your free trial for up to 20.',
    trial: true,
  });
  assert.equal(limitInfo({ count: 0, isPro: false }), null);
  assert.equal(limitInfo({ count: 19, isPro: true }), null);
  assert.equal(limitInfo({ count: 20, isPro: true }).trial, false);
  // The database's answer (0068's trigger).
  assert.equal(limitInfo({ error: { hint: 'rate_alert_limit_free', message: 'x' } }).trial, true);
  assert.equal(limitInfo({ error: { hint: 'rate_alert_limit_pro', message: 'x' } }).trial, false);
  assert.equal(limitInfo({ error: { message: 'network' } }), null);
});
