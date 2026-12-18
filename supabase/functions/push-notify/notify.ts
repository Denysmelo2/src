// push-notify — the pure part: which boosts a person hears about, and the
// words (handover docs/HANDOVER_CLAUDE_CODE_2026-12-18e-app-instalavel-e-
// push.md; src 0070).
//
// At most one boost notice a day per person, on their favourite stores:
//   * one store:  "Boots is boosted: 12% on Quidco (was 6%)" — the free
//     version leaves the platform out ("Boots is boosted: 12% (was 6%)");
//     the tap opens the store page;
//   * more:       "3 of your favourites are boosted today", the stores and
//     rates in the body; the tap opens /alerts.
// Events: entered_boost and rate_up since the person's last boost notice
// (at most 48 hours back), retired platforms out.
//
// Pure: tests/pushNotify.test.js runs this file under plain Node.

import { platformLabel } from '../daily-boost-digest/digest.ts';
import type { Notice } from '../_shared/pushRules.ts';

// The retired platforms of 0064 / 0067 / 0068.
export const RETIRED = ['topcashback', 'topcashback-giftcards', 'cheddar', 'airtime'];

export type BoostEvent = {
  store_id: string;
  platform: string;
  offer_table: string | null;
  event: string;
  old_rate: number | string | null;
  new_rate: number | string | null;
  detected_at: string;
};

export type Store = { id: string; name: string; slug: string | null };

export type Boost = {
  storeId: string;
  storeName: string;
  storeSlug: string | null;
  platform: string;
  offerTable: string;
  rate: number;
  was: number | null;
};

const HOUR = 60 * 60 * 1000;

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? x : null;
};
const round2 = (x: number) => Math.round(x * 100) / 100;

/** Where this run starts for a person: their last boost notice, at most
 *  48 hours back; 24 hours back for a first one. */
export function sinceFor(lastSent: string | null | undefined, now = Date.now()): string {
  const floor = now - 48 * HOUR;
  const last = lastSent ? Date.parse(lastSent) : NaN;
  if (Number.isFinite(last)) return new Date(Math.max(last, floor)).toISOString();
  return new Date(now - 24 * HOUR).toISOString();
}

/** One boost notice a day: false when the last one went out under 20 hours ago. */
export function canSendToday(lastSent: string | null | undefined, now = Date.now()): boolean {
  const last = lastSent ? Date.parse(lastSent) : NaN;
  return !Number.isFinite(last) || now - last >= 20 * HOUR;
}

/** The best boost per store: % before Avios per £1 (not comparable), then
 *  the highest rate. Stores in the order of their best boost. */
export function bestBoosts(events: BoostEvent[], stores: Map<string, Store>, favouriteIds: Set<string>, since: string): Boost[] {
  const sinceMs = Date.parse(since);
  const best = new Map<string, Boost>();
  for (const e of events || []) {
    if (!favouriteIds.has(e.store_id)) continue;
    if (e.event !== 'entered_boost' && e.event !== 'rate_up') continue;
    if (RETIRED.includes(String(e.platform || '').toLowerCase())) continue;
    if (!(Date.parse(e.detected_at) > sinceMs)) continue;
    const rate = num(e.new_rate);
    const store = stores.get(e.store_id);
    if (rate == null || !store) continue;
    const was = num(e.old_rate);
    const b: Boost = {
      storeId: e.store_id,
      storeName: store.name,
      storeSlug: store.slug,
      platform: e.offer_table === 'points' ? 'Avios eStore' : platformLabel(e.platform),
      offerTable: e.offer_table || 'cashback',
      rate,
      was: was != null && was < rate ? was : null,
    };
    const cur = best.get(e.store_id);
    if (!cur || better(b, cur)) best.set(e.store_id, b);
  }
  return [...best.values()].sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : a.storeName.localeCompare(b.storeName)));
}

function better(a: Boost, b: Boost) {
  const ap = a.offerTable !== 'points';
  const bp = b.offerTable !== 'points';
  if (ap !== bp) return ap;
  return a.rate > b.rate;
}

/** "12%", "5 Avios per £1". */
export function boostRate(b: Pick<Boost, 'offerTable'>, v: number): string {
  return b.offerTable === 'points' ? `${round2(v)} Avios per £1` : `${round2(v)}%`;
}

function storePath(b: Boost, from: string) {
  return `/store/${encodeURIComponent(b.storeSlug || b.storeId)}?from=${from}`;
}

/** The notice for a person's boosts, or null when there is none. */
export function boostNotice(boosts: Boost[], version: 'pro' | 'free'): Notice | null {
  if (!boosts.length) return null;
  const pro = version === 'pro';
  if (boosts.length === 1) {
    const b = boosts[0];
    const was = b.was != null ? ` (was ${boostRate(b, b.was)})` : '';
    return {
      title: `${b.storeName} is boosted: ${boostRate(b, b.rate)}${pro ? ` on ${b.platform}` : ''}${was}`,
      body: pro ? 'Tap to see the best route.' : 'Tap to see the store.',
      url: storePath(b, 'push'),
      tag: 'boost',
    };
  }
  const shown = boosts.slice(0, 3).map((b) => `${b.storeName} ${boostRate(b, b.rate)}${pro ? ` on ${b.platform}` : ''}`);
  const more = boosts.length - shown.length;
  return {
    title: `${boosts.length} of your favourites are boosted today`,
    body: `${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`,
    url: '/alerts?from=push',
    tag: 'boost',
  };
}

/** The "Send a test" notice. Its tag carries the time (handover 18h), so two
 *  tests are two notices in the tray and the app icon shows 2, not 1. */
export function testNotice(now: number = Date.now()): Notice {
  return {
    title: 'SnapGain alerts are on',
    body: 'This is a test. Boosts on your favourites and your rate alerts will arrive like this.',
    url: '/alerts?from=push_test',
    tag: `test-${now}`,
  };
}
