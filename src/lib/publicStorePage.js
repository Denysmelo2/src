// The public store pages for Google, /cashback/:slug (handover
// docs/HANDOVER_CLAUDE_CODE_2026-12-25-paginas-de-loja.md). The page shows
// what the search with no login shows (handover 18/12/2026 f): the 3rd best
// route, never NX, the 2 best only counted. On top of that: the rate history
// of the platform of the route shown (only that one), how many times the
// store's rates changed in 90 days (a count, no rate), whether there is a
// student discount (yes or no), and up to 6 similar stores.
//
// Only stores with 3 or more platforms, NX and the retired ones left out,
// get a page (owner, 25/12/2026): then there is always a 3rd route to show.
// The others answer 404.
//
// Runs in the public-best-route Edge Function (engine.js, made by
// `npm run build:edge` from lib/publicEdge.js), with the same engine and the
// same reads as the search.

import { NX_WORD, pickPublicRoute, readActiveStore, storeRoutes, PUBLIC_MAX_LOCKED } from '@/lib/publicBestRoute';
import { PUBLIC_EXAMPLE_GBP } from '@/lib/publicRoute';
import { isNxPlatform } from '@/lib/strategies';
import { hiddenBeforeIso } from '@/lib/dataFreshness';
import { RETIRED_PLATFORMS, sourceLabel } from '@/lib/rateHistory';

/** A store needs at least this many platforms (no NX, no retired) for a page. */
export const PAGE_MIN_PLATFORMS = 3;

/** Days of rate history on the page. */
export const PAGE_HISTORY_DAYS = 90;

/** Similar stores linked from a page. */
export const PAGE_RELATED_MAX = 6;

/** The category every store with a gift card has: says nothing about the store. */
const GENERIC_CATEGORIES = new Set(['gift-card', 'gift-cards', 'other']);

const OFFER_TABLES = new Set(['cashback', 'gift_card', 'points']);

/** Is `slug` a store slug the page can look up? (stores.slug is ^[a-z0-9-]+$) */
export function isSlug(slug) {
  return typeof slug === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/.test(slug);
}

/**
 * The platform as the page count sees it: lower case, or null for NX, a
 * retired platform or no name. "quidco" and "quidco-giftcards" count as two
 * (two kinds of offer, two routes).
 */
export function pagePlatform(platform) {
  const key = String(platform || '').trim().toLowerCase();
  if (!key || RETIRED_PLATFORMS.includes(key)) return null;
  if (isNxPlatform(key) || NX_WORD.test(key)) return null;
  return key;
}

/** The platforms of one store's offers (fetchStoreOffers shape), as a Set. */
export function pagePlatforms(offers) {
  const set = new Set();
  const add = (p) => {
    const key = pagePlatform(p);
    if (key) set.add(key);
  };
  for (const o of offers?.cashbackOffers || []) add(o.platform);
  for (const o of offers?.giftCardOffers || []) add(o.platform);
  for (const o of offers?.pointOffers || []) add(o.airline);
  return set;
}

/** Does a store with these offers get a page? */
export function hasStorePage(offers) {
  return pagePlatforms(offers).size >= PAGE_MIN_PLATFORMS;
}

/**
 * Offer rows of every store ({ store_id, platform, last_verified_at }) ->
 * Map store_id -> { platforms: n, updated_at } for the stores with a page.
 */
export function pageStoreCounts(rows) {
  const by = new Map();
  for (const r of rows || []) {
    const key = pagePlatform(r?.platform);
    if (!key || !r.store_id) continue;
    if (!by.has(r.store_id)) by.set(r.store_id, { set: new Set(), updated_at: null });
    const s = by.get(r.store_id);
    s.set.add(key);
    if (r.last_verified_at && (!s.updated_at || r.last_verified_at > s.updated_at)) s.updated_at = r.last_verified_at;
  }
  const out = new Map();
  for (const [id, s] of by) {
    if (s.set.size >= PAGE_MIN_PLATFORMS) out.set(id, { platforms: s.set.size, updated_at: s.updated_at });
  }
  return out;
}

/** The store's categories that say something ("beauty", not "gift-card"). */
export function storeCategories(category) {
  const list = Array.isArray(category) ? category : category ? [category] : [];
  return list.filter((c) => typeof c === 'string' && c && !GENERIC_CATEGORIES.has(c));
}

/**
 * Up to `max` stores with a page that share a category with `store`: most
 * categories in common first, then most platforms, then by name.
 * -> [{ slug, name }]
 */
export function pickRelated(store, pageStores, max = PAGE_RELATED_MAX) {
  const mine = new Set(storeCategories(store?.category));
  if (mine.size === 0) return [];
  return (pageStores || [])
    .filter((s) => s && s.id !== store.id && s.slug !== store.slug)
    .map((s) => ({ s, shared: storeCategories(s.category).filter((c) => mine.has(c)).length }))
    .filter((x) => x.shared > 0)
    .sort(
      (a, b) =>
        b.shared - a.shared ||
        (b.s.platforms || 0) - (a.s.platforms || 0) ||
        String(a.s.name).localeCompare(String(b.s.name))
    )
    .slice(0, max)
    .map((x) => ({ slug: x.s.slug, name: x.s.name }));
}

/**
 * Where the rate history of the route shown comes from: its first layer
 * (the platform the visitor opens first). null for a curated route or a
 * fixed Avios bonus (no daily rate to draw).
 * -> { offer_table, platform, verified_at } | null
 */
export function routeSource(item) {
  if (!item || item.source !== 'auto') return null;
  const first = item.strategy?.layers?.[0];
  if (!first || first.fixedBonus || !OFFER_TABLES.has(first.kind) || !first.platform) return null;
  if (!pagePlatform(first.platform)) return null;
  return { offer_table: first.kind, platform: first.platform, verified_at: first.lastVerifiedAt || null };
}

const sameSource = (row, src) =>
  row?.offer_table === src.offer_table &&
  String(row.platform || '').trim().toLowerCase() === String(src.platform).trim().toLowerCase();

/**
 * store_rate_history rows -> the daily rate of `src` only, oldest first:
 * [{ day: 'YYYY-MM-DD', rate }].
 */
export function historyOf(rows, src) {
  if (!src) return [];
  const byDay = new Map();
  for (const r of rows || []) {
    if (!sameSource(r, src)) continue;
    const rate = Number(r.rate);
    if (r.rate == null || !Number.isFinite(rate)) continue;
    byDay.set(String(r.day).slice(0, 10), Math.round(rate * 100) / 100);
  }
  return [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, rate]) => ({ day, rate }));
}

/**
 * How many times any rate of the store changed in the history: for every
 * platform (retired ones left out), each day whose rate differs from the
 * day before counts once. A count only: no rate leaves the server.
 */
export function countChanges(rows) {
  const series = new Map();
  for (const r of rows || []) {
    const platform = String(r?.platform || '').trim().toLowerCase();
    if (!platform || RETIRED_PLATFORMS.includes(platform)) continue;
    const rate = Number(r.rate);
    if (r.rate == null || !Number.isFinite(rate)) continue;
    const key = `${r.offer_table}|${platform}`;
    if (!series.has(key)) series.set(key, []);
    series.get(key).push([String(r.day).slice(0, 10), rate]);
  }
  let changes = 0;
  for (const list of series.values()) {
    list.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    for (let i = 1; i < list.length; i += 1) if (list[i][1] !== list[i - 1][1]) changes += 1;
  }
  return changes;
}

/** The newest last_verified_at among a store's offers, or null. */
export function newestOffer(offers) {
  let best = null;
  for (const list of [offers?.cashbackOffers, offers?.giftCardOffers, offers?.pointOffers]) {
    for (const o of list || []) {
      if (!pagePlatform(o.platform || o.airline)) continue;
      if (o.last_verified_at && (!best || o.last_verified_at > best)) best = o.last_verified_at;
    }
  }
  return best;
}

/**
 * What the function sends for one store page. Only the route shown (its
 * steps, £ and %), the count of better routes, the history of the shown
 * route's platform, counts and yes/no: never a better route, never NX.
 */
export function storePageResult({ store, picked, amount = PUBLIC_EXAMPLE_GBP, historyRows = [], student = false, related = [], fallbackUpdated = null }) {
  const view = picked?.view || null;
  const src = view ? routeSource(picked.item) : null;
  const history = historyOf(historyRows, src);
  const route = view
    ? {
        title: view.title,
        steps: view.steps,
        display: view.display,
        pct: view.pct,
        conditions: view.conditions || null,
        link: view.openUrl || null,
        link_label: view.openLabel || null,
      }
    : null;
  return {
    store: {
      id: store.id,
      slug: store.slug,
      name: store.name,
      category: storeCategories(store.category)[0] || null,
      logo_url: store.logo_url || null,
      domain: store.domain || null,
    },
    amount,
    route,
    rank: view ? picked.rank : null,
    locked: Math.min(PUBLIC_MAX_LOCKED, picked?.better || 0),
    history,
    history_label: src && history.length ? sourceLabel({ platform: src.platform, offerTable: src.offer_table, unit: src.offer_table === 'points' ? 'points' : 'pct' }) : null,
    history_unit: src && history.length ? (src.offer_table === 'points' ? 'points' : 'pct') : null,
    changes90: countChanges(historyRows),
    student: Boolean(student),
    related: related.slice(0, PAGE_RELATED_MAX),
    updated_at: src?.verified_at || fallbackUpdated || null,
  };
}

// ── Reads ──────────────────────────────────────────────────────────────

const PAGE_SIZE = 1000;
const ID_CHUNK = 100;
const LIST_MAX_AGE_MS = 30 * 60 * 1000;
let listCache = null; // { at, stores }

async function readAllPages(client, table, platformColumn, cutoff) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await client
      .from(table)
      .select(`id, store_id, ${platformColumn}, last_verified_at`)
      .eq('is_active', true)
      .gte('last_verified_at', cutoff)
      .order('id')
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    for (const r of data || []) rows.push({ store_id: r.store_id, platform: r[platformColumn], last_verified_at: r.last_verified_at });
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

/**
 * Every store with a page: [{ id, slug, name, category, platforms,
 * updated_at }], by slug. Offers active and read in the last 30 days, as
 * everywhere on the site. Kept 30 minutes in this function instance.
 */
export async function loadPageStores(client, { now = Date.now(), fresh = false } = {}) {
  if (!fresh && listCache && now - listCache.at < LIST_MAX_AGE_MS) return listCache.stores;
  const cutoff = hiddenBeforeIso();
  const [cb, gc, pt] = await Promise.all([
    readAllPages(client, 'cashback_offers', 'platform', cutoff),
    readAllPages(client, 'gift_card_offers', 'platform', cutoff),
    readAllPages(client, 'point_offers', 'airline', cutoff),
  ]);
  const counts = pageStoreCounts([...cb, ...gc, ...pt]);
  const ids = [...counts.keys()];
  const stores = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await client
      .from('stores')
      .select('id, slug, name, category')
      .in('id', ids.slice(i, i + ID_CHUNK))
      .eq('is_active', true);
    if (error) throw new Error(`stores: ${error.message}`);
    for (const s of data || []) {
      if (!isSlug(s.slug)) continue;
      stores.push({ ...s, ...counts.get(s.id) });
    }
  }
  stores.sort((a, b) => (a.slug < b.slug ? -1 : 1));
  listCache = { at: now, stores };
  return stores;
}

/** For the sitemap and the landing: [{ slug, name, updated_at }]. */
export async function loadPageList(client, opts) {
  const stores = await loadPageStores(client, opts);
  return stores.map((s) => ({ slug: s.slug, name: s.name, updated_at: s.updated_at }));
}

/**
 * One store page by slug -> storePageResult(...), or null when the store
 * does not exist, is inactive or has fewer than 3 platforms (the page
 * answers 404).
 */
export async function loadPublicStorePage(client, slug, amount = PUBLIC_EXAMPLE_GBP) {
  if (!isSlug(slug)) return null;
  const store = await readActiveStore(client, 'slug', slug);
  if (!store) return null;
  const { offers, routes } = await storeRoutes(client, store, amount);
  if (!hasStorePage(offers)) return null;
  const picked = pickPublicRoute(routes, amount);

  const historyRead = client
    .rpc('store_rate_history', { p_store_id: store.id, p_days: PAGE_HISTORY_DAYS })
    .then(({ data, error }) => {
      if (error) throw new Error(error.message);
      return data || [];
    })
    .catch((err) => {
      // No history is a smaller page, not a broken one.
      console.warn('[store page] history:', err?.message || err);
      return [];
    });
  const relatedRead = loadPageStores(client).catch((err) => {
    console.warn('[store page] related:', err?.message || err);
    return [];
  });
  const [historyRows, pageStores] = await Promise.all([historyRead, relatedRead]);

  return storePageResult({
    store,
    picked,
    amount,
    historyRows,
    student: (offers.studentOffers || []).length > 0,
    related: pickRelated(store, pageStores),
    fallbackUpdated: newestOffer(offers),
  });
}
