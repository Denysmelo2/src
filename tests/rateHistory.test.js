// Rate history on the store page (handover 18/12/2026): rows from
// store_rate_history -> lines, "Best seen", "Today vs best", boosts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/aliasLoader.mjs', import.meta.url);
const {
  groupSeries,
  sliceFrom,
  hasChanges,
  bestSeen,
  bestSeenLine,
  todayVsBest,
  boostLine,
  pickLines,
  routeSourceKeys,
  formatRate,
  sourceLabel,
  rangeStart,
  daysBefore,
  daysSinceStart,
  historyFootnote,
} = await import('../src/lib/rateHistory.js');

const TODAY = '2026-12-18';
const row = (day, platform, rate, extra = {}) => ({
  day,
  offer_table: 'cashback',
  platform,
  unit: 'pct',
  rate,
  boosts: 0,
  ...extra,
});

/** `n` days of `platform` ending today, rate from `rateOf(i)` (i = 0 is the oldest). */
function series(platform, n, rateOf, extra = {}) {
  return Array.from({ length: n }, (_, i) => row(daysBefore(TODAY, n - 1 - i), platform, rateOf(i), extra));
}

test('groupSeries sorts days that arrive out of order', () => {
  const [s] = groupSeries([row('2026-12-03', 'quidco', 3), row('2026-12-01', 'quidco', 1), row('2026-12-02', 'quidco', 2)]);
  assert.deepEqual(s.points.map((p) => p.day), ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.deepEqual(s.points.map((p) => p.rate), [1, 2, 3]);
  assert.equal(s.key, 'cashback|quidco');
  assert.equal(s.unit, 'pct');
});

test('groupSeries: two rows on the same day, the last one wins', () => {
  const [s] = groupSeries([row('2026-12-01', 'quidco', 4), row('2026-12-01', 'quidco', 7)]);
  assert.equal(s.points.length, 1);
  assert.equal(s.points[0].rate, 7);
});

test('groupSeries leaves out retired platforms and rows without a number', () => {
  const out = groupSeries([
    row('2026-12-01', 'TopCashback', 9),
    row('2026-12-01', 'topcashback-giftcards', 9, { offer_table: 'gift_card' }),
    row('2026-12-01', 'quidco', null),
    row('2026-12-02', 'quidco', 'abc'),
    row('2026-12-03', 'quidco', 5),
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].platform, 'quidco');
  assert.deepEqual(out[0].points.map((p) => p.rate), [5]);
});

test('groupSeries: no rows, no sources; points rows get the points unit', () => {
  assert.deepEqual(groupSeries([]), []);
  assert.deepEqual(groupSeries(null), []);
  const [s] = groupSeries([{ day: TODAY, offer_table: 'points', platform: 'British Airways Avios', unit: 'points', rate: 8, boosts: 0 }]);
  assert.equal(s.unit, 'points');
  assert.equal(formatRate(8, s), '8 Avios per £1');
  assert.equal(sourceLabel(s), 'Avios');
});

test('hasChanges: a flat history has none', () => {
  assert.equal(hasChanges(groupSeries(series('quidco', 90, () => 5))), false);
  assert.equal(hasChanges(groupSeries(series('quidco', 90, (i) => (i < 30 ? 5 : 6)))), true);
  assert.equal(hasChanges([]), false);
});

test('bestSeen: the highest rate, the most recent day on a tie; points kept apart', () => {
  const sources = groupSeries([
    row('2026-11-01', 'quidco', 15),
    row('2026-11-28', 'quidco', 15),
    row('2026-11-10', 'jamdoughnut', 12, { offer_table: 'gift_card' }),
    { day: '2026-11-05', offer_table: 'points', platform: 'British Airways Avios', unit: 'points', rate: 40, boosts: 0 },
  ]);
  const best = bestSeen(sources);
  assert.equal(best.rate, 15);
  assert.equal(best.day, '2026-11-28');
  assert.equal(best.source.platform, 'quidco');
  assert.equal(bestSeenLine(best), 'Best seen: 15% on Quidco, 28 Nov');
  assert.equal(bestSeen(sources, 'points').rate, 40);
});

test('todayVsBest: close to the best -> good time to buy', () => {
  const sources = groupSeries(series('quidco', 90, (i) => (i === 40 ? 10 : 9.5)));
  const v = todayVsBest(sources, TODAY);
  assert.equal(v.kind, 'good');
  assert.equal(v.text, 'Good time to buy: today is close to the best rate of the last 90 days.');
});

test('todayVsBest: far below the best -> worth waiting, with the best rate', () => {
  const sources = groupSeries(series('quidco', 90, (i) => (i === 40 ? 15 : 6)));
  const v = todayVsBest(sources, TODAY);
  assert.equal(v.kind, 'wait');
  assert.equal(v.text, "This store often pays more: best in 90 days was 15%. Worth waiting if you're not in a hurry.");
});

test('todayVsBest looks at the last 90 days only, and at sources read today', () => {
  // 20% 100 days ago is out of the window.
  const old = groupSeries([row(daysBefore(TODAY, 100), 'quidco', 20), ...series('quidco', 90, () => 6)]);
  assert.equal(todayVsBest(old, TODAY).kind, 'good');
  // A source whose last row is a week old (EverUp) is not "today".
  const stale = groupSeries([
    ...series('everup', 80, () => 12, { offer_table: 'gift_card' }).map((r) => ({ ...r, day: daysBefore(r.day, 7) })),
    ...series('quidco', 90, () => 6),
  ]);
  const v = todayVsBest(stale, TODAY);
  assert.equal(v.today.source.platform, 'quidco');
  assert.equal(v.kind, 'wait');
  assert.equal(todayVsBest([], TODAY), null);
});

test('boostLine counts the boosts that started in the last 90 days', () => {
  const rows = series('quidco', 120, () => 5);
  rows[0].boosts = 1; // 119 days ago: out
  rows[60].boosts = 1;
  rows[100].boosts = 2;
  assert.equal(boostLine(groupSeries(rows), TODAY), 'Boosted 3 times in the last 90 days');
  rows[100].boosts = 0;
  assert.equal(boostLine(groupSeries(rows), TODAY), 'Boosted 1 time in the last 90 days');
  rows[60].boosts = 0;
  assert.equal(boostLine(groupSeries(rows), TODAY), null);
});

test('pickLines: route sources first, plus the top source, at most 4', () => {
  const sources = groupSeries([
    ...series('quidco', 10, () => 6),
    ...series('rakuten', 10, () => 4),
    ...series('picodi', 10, () => 3),
    ...series('NX Rewards', 10, () => 10),
    ...series('jamdoughnut', 10, (i) => (i === 3 ? 20 : 4), { offer_table: 'gift_card' }),
  ]);
  const routes = [
    { layers: [{ kind: 'cashback', platform: 'NX Rewards' }] },
    { layers: [{ kind: 'gift_card', platform: 'JamDoughnut' }, { kind: 'cashback', platform: 'Quidco' }] },
    { layers: [{ kind: 'cashback', platform: 'Rakuten' }] },
    { layers: [{ kind: 'cashback', platform: 'Picodi' }] },
  ];
  const keys = routeSourceKeys(routes);
  assert.deepEqual(keys, ['cashback|NX Rewards', 'gift_card|JamDoughnut', 'cashback|Quidco', 'cashback|Rakuten', 'cashback|Picodi']);
  const lines = pickLines(sources, keys);
  assert.equal(lines.length, 4);
  assert.deepEqual(lines.map((l) => l.platform), ['NX Rewards', 'jamdoughnut', 'quidco', 'rakuten']);

  // The top source is not in a route: it takes the last place.
  const lines2 = pickLines(sources, ['cashback|quidco', 'cashback|rakuten', 'cashback|picodi', 'cashback|NX Rewards']);
  assert.equal(lines2.length, 4);
  assert.equal(lines2[3].platform, 'jamdoughnut');
  assert.deepEqual(lines2.slice(0, 3).map((l) => l.platform), ['quidco', 'rakuten', 'picodi']);

  // Nothing matches: the highest sources.
  assert.deepEqual(pickLines(sources, []).map((l) => l.platform), ['jamdoughnut', 'NX Rewards', 'quidco', 'rakuten']);
});

test('periods: 90 days and since June', () => {
  assert.equal(rangeStart('90d', TODAY), '2026-09-20');
  assert.equal(rangeStart('since_june', TODAY), '2026-06-01');
  assert.equal(daysSinceStart(TODAY), 201);
  const s = groupSeries(series('quidco', 201, () => 5));
  assert.equal(sliceFrom(s, rangeStart('90d', TODAY))[0].points.length, 90);
  assert.equal(sliceFrom(s, '2027-01-01').length, 0);
});

test('the note under the chart names the first day of the daily photo', () => {
  assert.equal(
    historyFootnote('2026-12-19'),
    'History starts on 1 June 2026. Before 19 December 2026 only boosts were recorded, so older lines can miss changes made outside a boost.'
  );
  assert.equal(
    historyFootnote(null),
    'History starts on 1 June 2026. Until December 2026 only boosts were recorded, so older lines can miss changes made outside a boost.'
  );
});
