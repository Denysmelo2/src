// The best route of one store for a visitor with no account (handover
// 17/12/2026, part B). The route itself comes from lib/bestRoute.js, the
// same engine as /compare; this file only turns it into what the landing
// page shows and keeps the light "3 stores per visitor" limit.

import { savingSummary } from '@/lib/bestRoute';
import { platformLabel } from '@/lib/platformNames';
import { resolveOpenUrl } from '@/lib/affiliateLinks';

/** The example purchase the landing page prices every route at. */
export const PUBLIC_EXAMPLE_GBP = 50;

/** Stores a visitor can look at before the signup invite takes over. */
export const PUBLIC_STORE_LIMIT = 3;

/** localStorage key: the ids of the stores this browser has looked at. */
export const PUBLIC_STORAGE_KEY = 'sg_public_routes';

const KIND_SUFFIX = { gift_card: ' gift card' };

/**
 * What the landing page shows for a route item (lib/bestRoute.js):
 * { title, steps: ["Rakuten", "JamDoughnut gift card"], display: "£3.00"
 *   (or "Up to 900 Avios" when a layer's rate is only a ceiling),
 *   pct: 6, conditions: 'Up to' or null, openUrl, openLabel } or null.
 * Automatic routes list their platforms in order and open the first one
 * through its affiliate link, as /compare does. A curated route shows its
 * title only: its step-by-step guide is for signed-in users.
 */
export function publicRouteView(item, amount = PUBLIC_EXAMPLE_GBP) {
  const saving = savingSummary(item, amount);
  if (!saving || !(saving.gbp > 0)) return null;
  const view = { title: saving.title, steps: [], display: saving.display, pct: saving.pct, conditions: null, openUrl: null, openLabel: null };
  if (item.source !== 'auto' || !item.strategy) {
    view.steps = saving.title ? [saving.title] : [];
    return view;
  }
  const layers = item.strategy.layers || [];
  // A layer whose rate is only a ceiling ("Up to 18 Avios per £1", "Up to
  // 8% cashback") makes the whole figure a ceiling. A range ("£1.50–£5.00")
  // already says so.
  if (layers.some((l) => l?.isUpTo && l.ratePctMax == null)) {
    view.conditions = 'Up to';
    if (!/^up to /i.test(view.display)) view.display = `Up to ${view.display}`;
  }
  view.steps = layers.map((l) => `${platformLabel(l.platform)}${KIND_SUFFIX[l.kind] || ''}`).filter(Boolean);
  const first = layers[0];
  const url =
    item.strategy.openUrl ||
    resolveOpenUrl({ rowUrl: first?.affiliateLink || null, platform: first?.platform, fallback: null });
  // Only a real outside link: never the internal store page, which needs
  // an account.
  if (url && /^https:\/\//i.test(url)) {
    view.openUrl = url;
    view.openLabel = `Open ${platformLabel(first?.platform)}`;
  }
  return view;
}

/** 3 -> "3rd", 4 -> "4th", 11 -> "11th", 22 -> "22nd". */
export function ordinal(n) {
  const k = Math.trunc(Number(n));
  if (!Number.isFinite(k) || k < 1) return '';
  const teen = k % 100 >= 11 && k % 100 <= 13;
  const suffix = teen ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[k % 10] || 'th';
  return `${k}${suffix}`;
}

/** "2 better routes at Currys" / "1 better route at Currys". */
export function lockedTitle(locked, storeName, hasRoute) {
  const n = Number(locked) || 0;
  const noun = n === 1 ? 'route' : 'routes';
  return hasRoute ? `${n} better ${noun} at ${storeName}` : `We found ${n} ${noun} at ${storeName}`;
}

/**
 * The public-best-route answer as the landing page uses it:
 * { route, rank, locked, hasPage }. An answer from the old function (no `rank`:
 * its route was the best one, NX included) shows no route, only the
 * locked count, so the page and the function can go live in any order.
 */
export function readPublicAnswer(data) {
  if (!data) return { route: null, rank: null, locked: 0, hasPage: false };
  const cap = (n) => Math.max(0, Math.min(2, Math.trunc(Number(n)) || 0));
  if (data.rank == null && !('locked' in data)) {
    return { route: null, rank: null, locked: cap((data.route ? 1 : 0) + (Number(data.others) || 0)), hasPage: false };
  }
  const rank = Number(data.rank);
  const route = data.route && rank >= 1 ? data.route : null;
  // has_page (25/12/2026): the store has a public page, /cashback/:slug.
  return { route, rank: route ? rank : null, locked: cap(data.locked), hasPage: data.has_page === true };
}

/** The public store page of a store (handover 25/12/2026). */
export const storePagePath = (slug) => `/cashback/${slug}`;

/** The store ids saved in `storage` (a Storage-like object); [] on any error. */
export function readViewedStores(storage) {
  try {
    const raw = storage?.getItem(PUBLIC_STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Can this visitor see `storeId`? A store already seen always opens again;
 * a new one only while fewer than PUBLIC_STORE_LIMIT have been seen.
 */
export function canViewStore(viewed, storeId) {
  if (!storeId) return false;
  return viewed.includes(storeId) || viewed.length < PUBLIC_STORE_LIMIT;
}

/** Adds `storeId` to the list and saves it; returns the new list. */
export function recordViewedStore(storage, viewed, storeId) {
  if (!storeId || viewed.includes(storeId)) return viewed;
  const next = [...viewed, storeId];
  try {
    storage?.setItem(PUBLIC_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode or storage off: the limit simply does not hold there.
  }
  return next;
}
