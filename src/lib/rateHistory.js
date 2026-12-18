// A store's rate history (handover 18/12/2026, "Histórico de taxas por
// loja"). The daily series comes from the database function
// store_rate_history (migration 0064): one row per London day and source,
// { day: 'YYYY-MM-DD', offer_table, platform, unit: 'pct' | 'points',
//   rate, boosts }. This file turns those rows into what the store page
// shows: the lines, "Best seen", "Today vs best" and the boost count.
//
// What the history can and cannot say: until December 2026 the database
// only wrote an event when a rate entered or left a boost, or moved during
// one. From then on every change is recorded (rate_changes, 0065). The
// page says so.

import { platformLabel } from '@/lib/platformNames';
import { pointUnitLabel } from '@/lib/strategies';

/** Platforms that left the comparison; never shown in the history. Same
 *  list as `retired` in migration 0064. */
export const RETIRED_PLATFORMS = ['topcashback', 'topcashback-giftcards', 'cheddar', 'airtime'];

/** The first day with events (booster_events starts on 01/06/2026). */
export const HISTORY_START = '2026-06-01';

/** At most this many lines on the chart. */
export const MAX_LINES = 4;

/** "Good time to buy" when today's best is at least this share of the best. */
export const GOOD_TIME_SHARE = 0.9;

const DAY_MS = 86_400_000;

const toDay = (s) => String(s).slice(0, 10);
const dayNumber = (day) => Math.round(Date.parse(`${toDay(day)}T00:00:00Z`) / DAY_MS);

/** 'YYYY-MM-DD' `n` days before `day` (n = 0 is the same day). */
export function daysBefore(day, n) {
  return new Date((dayNumber(day) - n) * DAY_MS).toISOString().slice(0, 10);
}

/** The London date of `now` as 'YYYY-MM-DD'. */
export function londonToday(now = new Date()) {
  return now.toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
}

/** How many days "Since June" covers on `today` (HISTORY_START included). */
export function daysSinceStart(today) {
  return Math.max(1, dayNumber(today) - dayNumber(HISTORY_START) + 1);
}

/** The two periods the page offers. */
export const RANGES = [
  { id: '90d', label: '90 days' },
  { id: 'since_june', label: 'Since June' },
];

/** The first day of `range` on `today`. */
export function rangeStart(range, today) {
  return range === 'since_june' ? HISTORY_START : daysBefore(today, 89);
}

export const isRetired = (platform) => RETIRED_PLATFORMS.includes(String(platform || '').trim().toLowerCase());

/** "Quidco", "JamDoughnut gift card", "Avios". */
export function sourceLabel(src) {
  if (src.unit === 'points') return pointUnitLabel(src.platform);
  const name = platformLabel(src.platform);
  if (src.offerTable === 'gift_card' && !/gift card/i.test(name)) return `${name} gift card`;
  return name;
}

const trim = (n) => String(Math.round(Number(n) * 100) / 100);

/** "15%" or "8 Avios per £1". */
export function formatRate(rate, src) {
  if (src.unit === 'points') return `${trim(rate)} ${pointUnitLabel(src.platform)} per £1`;
  return `${trim(rate)}%`;
}

/**
 * The note under the chart. Since 0067 every rate is photographed once a
 * day; before the first photo only boosts were recorded (booster_events).
 * `firstPhotoDay`: the earliest day in rate_snapshots, or null before the
 * first photo.
 */
export function historyFootnote(firstPhotoDay) {
  const when = firstPhotoDay
    ? `Before ${new Date(`${toDay(firstPhotoDay)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`
    : 'Until December 2026';
  return `History starts on 1 June 2026. ${when} only boosts were recorded, so older lines can miss changes made outside a boost.`;
}

/** "28 Nov". */
export function formatDay(day) {
  return new Date(`${toDay(day)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/**
 * Rows from store_rate_history -> one source per offer_table + platform:
 * { key, offerTable, platform, unit, points: [{ day, rate, boosts }] },
 * points sorted by day (the last row of a day wins), retired platforms
 * and rows without a number left out.
 */
export function groupSeries(rows) {
  const byKey = new Map();
  for (const r of rows || []) {
    if (!r || isRetired(r.platform)) continue;
    const rate = Number(r.rate);
    if (r.rate == null || !Number.isFinite(rate)) continue;
    const offerTable = r.offer_table;
    const key = `${offerTable}|${r.platform}`;
    if (!byKey.has(key)) {
      byKey.set(key, {
        key,
        offerTable,
        platform: r.platform,
        unit: r.unit === 'points' || offerTable === 'points' ? 'points' : 'pct',
        byDay: new Map(),
      });
    }
    byKey.get(key).byDay.set(toDay(r.day), { day: toDay(r.day), rate, boosts: Number(r.boosts) || 0 });
  }
  return [...byKey.values()].map(({ byDay, ...src }) => ({
    ...src,
    points: [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)),
  }));
}

/** The sources cut to the days from `fromDay` on; sources left empty go. */
export function sliceFrom(sources, fromDay) {
  return sources
    .map((s) => ({ ...s, points: s.points.filter((p) => p.day >= fromDay) }))
    .filter((s) => s.points.length > 0);
}

const maxOf = (s) => Math.max(...s.points.map((p) => p.rate));

/** Did any rate move in the whole history? (No: the page shows one line of text.) */
export function hasChanges(sources) {
  return sources.some((s) => s.points.some((p) => p.rate !== s.points[0].rate));
}

/** The unit "Best seen" and "Today vs best" talk about: % when the store has any. */
export function mainUnit(sources) {
  return sources.some((s) => s.unit === 'pct') ? 'pct' : sources.length ? 'points' : null;
}

/**
 * The highest rate in `sources` (one unit), with its source and day; on a
 * tie the most recent day. -> { rate, day, source } or null.
 */
export function bestSeen(sources, unit = mainUnit(sources)) {
  let best = null;
  for (const s of sources) {
    if (s.unit !== unit) continue;
    for (const p of s.points) {
      if (!best || p.rate > best.rate || (p.rate === best.rate && p.day > best.day)) {
        best = { rate: p.rate, day: p.day, source: s };
      }
    }
  }
  return best;
}

/** The best rate on `today` among sources that have a row for today. */
export function todayBest(sources, today, unit = mainUnit(sources)) {
  let best = null;
  for (const s of sources) {
    if (s.unit !== unit) continue;
    const p = s.points.find((x) => x.day === today);
    if (p && (!best || p.rate > best.rate)) best = { rate: p.rate, day: today, source: s };
  }
  return best;
}

/** Boosts that started in `sources` (already cut to the period). */
export function boostCount(sources) {
  return sources.reduce((n, s) => n + s.points.reduce((m, p) => m + (p.boosts || 0), 0), 0);
}

/**
 * The sentence comparing today with the last 90 days.
 * `sources`: the whole history; `today`: 'YYYY-MM-DD'.
 * -> { kind: 'good' | 'wait', text, best, today } or null.
 */
export function todayVsBest(sources, today) {
  const last90 = sliceFrom(sources, daysBefore(today, 89));
  const unit = mainUnit(last90);
  const best = bestSeen(last90, unit);
  const now = todayBest(last90, today, unit);
  if (!best || !now) return null;
  if (now.rate >= best.rate * GOOD_TIME_SHARE) {
    return { kind: 'good', text: 'Good time to buy: today is close to the best rate of the last 90 days.', best, today: now };
  }
  return {
    kind: 'wait',
    text: `This store often pays more: best in 90 days was ${formatRate(best.rate, best.source)}. Worth waiting if you're not in a hurry.`,
    best,
    today: now,
  };
}

/** "Boosted 3 times in the last 90 days", or null when none. */
export function boostLine(sources, today) {
  const n = boostCount(sliceFrom(sources, daysBefore(today, 89)));
  if (!n) return null;
  return `Boosted ${n} ${n === 1 ? 'time' : 'times'} in the last 90 days`;
}

/** "Best seen: 15% on Quidco, 28 Nov". */
export function bestSeenLine(best) {
  if (!best) return null;
  return `Best seen: ${formatRate(best.rate, best.source)} on ${sourceLabel(best.source)}, ${formatDay(best.day)}`;
}

/**
 * The key ('offer_table|platform') of each source a route uses, in route
 * order. `routes`: strategies from lib/strategies.js, best first.
 */
export function routeSourceKeys(routes) {
  const table = { cashback: 'cashback', gift_card: 'gift_card', points: 'points' };
  const keys = [];
  for (const r of routes || []) {
    for (const l of r?.layers || []) {
      const ot = table[l?.kind];
      if (!ot || !l.platform) continue;
      const key = `${ot}|${l.platform}`;
      if (!keys.includes(key)) keys.push(key);
    }
  }
  return keys;
}

/**
 * The lines to draw (at most MAX_LINES): the sources of today's best
 * routes, in route order, plus the source with the highest rate in the
 * period. Matching is on offer_table + platform, ignoring case.
 */
export function pickLines(sources, routeKeys, max = MAX_LINES) {
  const norm = (k) => String(k).toLowerCase();
  const byKey = new Map(sources.map((s) => [norm(s.key), s]));
  const fromRoutes = [];
  for (const k of routeKeys || []) {
    const s = byKey.get(norm(k));
    if (s && !fromRoutes.includes(s)) fromRoutes.push(s);
  }
  // No route matched anything in the history: the highest sources.
  if (fromRoutes.length === 0) {
    return [...sources].sort((a, b) => maxOf(b) - maxOf(a)).slice(0, max);
  }
  const top = bestSeen(sources)?.source || null;
  const picked = fromRoutes.slice(0, top && !fromRoutes.includes(top) ? max - 1 : max);
  if (top && !picked.includes(top)) picked.push(top);
  return picked;
}
