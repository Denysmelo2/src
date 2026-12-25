// The landing page's best route of one store, worked out on the server
// (Edge Function public-best-route, handover 17/12/2026 part B). Since
// 0062 a visitor with no login can't read the offer tables, so the
// function reads them with its own key and sends back one route of this
// store and how many better routes there are. Since 18/12/2026 (f) that is
// the 3rd best route without NX: the 2 best stay locked behind signup.
//
// Same reads as /compare (lib/storeRouteData.js) and the same engine
// (lib/bestRoute.js), with what a new trial user gets: stacks included,
// no saved card, no wallet filter and no student routes (student offers
// never show links or codes outside the app).
//
// The Edge Function runs a bundle of this file:
// supabase/functions/public-best-route/engine.js, made by
// `npm run build:edge`. tests/edgeEngine.test.js fails when it is stale.

import {
  fetchStoreOffers,
  fetchCuratedStrategies,
  fetchMilesPrograms,
  fetchPlatformReferralRows,
} from '@/lib/storeRouteData';
import { setPlatformReferrals } from '@/lib/affiliateLinks';
import { bestRouteForStore } from '@/lib/bestRoute';
import { publicRouteView, PUBLIC_EXAMPLE_GBP } from '@/lib/publicRoute';
import { isNxPlatform } from '@/lib/strategies';

/** The store columns the engine reads (as hooks/useCatalog.js useStoreSearch). */
const STORE_COLUMNS = 'id, slug, name, category, is_featured, logo_url, domain, in_nx_network';

/** How many routes better than the shown one the page may say exist (at most). */
export const PUBLIC_MAX_LOCKED = 2;

/** The rank (1-based, among the routes with money) a visitor sees first. */
export const PUBLIC_SHOWN_RANK = 3;

// "NX Rewards", "nxrewards", "nx_rewards", "NX" as a word, nxrewards.com.
const NX_TEXT = /\bnx\b|nx[\s_-]*rewards/i;

/**
 * Does this route use NX Rewards anywhere? NX is the strategy that pays
 * the most (it guarantees 10%), so it is for signed-in users only (owner,
 * 18/12/2026): an automatic route with NX in any layer, a curated route
 * with NX in its title or steps, or any link to NX.
 */
export function routeHasNx(item) {
  if (!item) return false;
  const texts = [item.title, item.subtitle, item.strategy?.openUrl];
  for (const l of item.strategy?.layers || []) texts.push(l?.platform, l?.affiliateLink);
  for (const p of item.curated?.live?.liveParts || []) texts.push(p?.platform);
  if (item.curated) texts.push(JSON.stringify(item.curated.steps ?? ''), item.curated.title);
  return texts.some((t) => isNxPlatform(t) || NX_TEXT.test(String(t || '')));
}

/**
 * The route a visitor sees, from the engine's list (handover 18/12/2026 f):
 * the 3rd best route (counting every route with money, NX included, in the
 * engine's order), or the next one without NX when the 3rd uses NX.
 * -> { item, view, rank, better }: the engine's item and its
 * publicRouteView, its 1-based rank, and how many routes pay more. With
 * fewer routes, item/view/rank are null and `better` counts them all.
 * The item never leaves the server; the store page reads its first layer
 * for the rate history (lib/publicStorePage.js).
 */
export function pickPublicRoute(routes, amount = PUBLIC_EXAMPLE_GBP) {
  const withMoney = (routes || []).filter((r) => Number(r?.gbpReturn) > 0);
  for (let i = PUBLIC_SHOWN_RANK - 1; i < withMoney.length; i += 1) {
    if (routeHasNx(withMoney[i])) continue;
    const view = publicRouteView(withMoney[i], amount);
    // Last guard: a view that still names NX (a title, a link) is skipped.
    if (!view || NX_TEXT.test(JSON.stringify(view))) continue;
    return { item: withMoney[i], view, rank: i + 1, better: i };
  }
  return { item: null, view: null, rank: null, better: withMoney.length };
}

/**
 * What the function sends back for one store, for a visitor with no login
 * (handover 18/12/2026 f): { store: { id, slug, name }, amount,
 * route: publicRouteView(...) or null, rank, locked }.
 *
 * The visitor sees pickPublicRoute's route. The better ones stay on the
 * server: only how many there are (`locked`, at most 2). With fewer
 * routes, `route` is null and `locked` says how many exist. Nothing about
 * NX ever leaves the server.
 */
export function publicRouteResult({ store, routes, amount = PUBLIC_EXAMPLE_GBP }) {
  const picked = pickPublicRoute(routes, amount);
  return {
    store: { id: store.id, slug: store.slug, name: store.name },
    amount,
    route: picked.view,
    rank: picked.rank,
    locked: Math.min(PUBLIC_MAX_LOCKED, picked.better),
  };
}

/** Is `id` a store id the function should look up (a uuid)? */
export function isStoreId(id) {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

/** The NX test the store page uses on its own texts (lib/publicStorePage.js). */
export const NX_WORD = NX_TEXT;

/**
 * Every offer of `store` and the engine's routes for a new trial user
 * (stacks, no saved card, no wallet, no student routes).
 * `client`: a Supabase client allowed to read the offers (service role).
 * -> { offers, routes }
 */
export async function storeRoutes(client, store, amount = PUBLIC_EXAMPLE_GBP) {
  const [offers, curatedStrategies, milesPrograms, referralRows] = await Promise.all([
    fetchStoreOffers(client, store.id),
    fetchCuratedStrategies(client, store.id, store.category || null),
    fetchMilesPrograms(client),
    fetchPlatformReferralRows(client),
  ]);
  if (offers.error) throw new Error(`offers: ${offers.error.message || offers.error}`);
  // Links and referral codes for the "Open" button, as on /compare.
  if (referralRows) setPlatformReferrals(referralRows);

  const { routes } = bestRouteForStore({
    store,
    amount,
    offers: {
      cashbackOffers: offers.cashbackOffers || [],
      pointOffers: offers.pointOffers || [],
      giftCardOffers: offers.giftCardOffers || [],
      bonusOffers: offers.bonusOffers || [],
      studentOffers: [],
    },
    milesPrograms,
    curatedStrategies,
    userWallet: null,
    includeStacks: true,
    isStudent: false,
    bestCard: null,
  });
  return { offers, routes };
}

/** One active store by id, with the columns the engine reads; null if none. */
export async function readActiveStore(client, column, value) {
  const { data: store, error } = await client
    .from('stores')
    .select(STORE_COLUMNS)
    .eq(column, value)
    .eq('is_active', true)
    .maybeSingle();
  if (error) throw new Error(`stores: ${error.message}`);
  return store || null;
}

/**
 * Reads one active store and works out its public best route.
 * `client`: a Supabase client allowed to read the offers (service role).
 * `hasPage(offers)`: does this store get a public page (/cashback/:slug,
 * handover 25/12/2026)? The search links to it when it does.
 * -> publicRouteResult(...) + { has_page }, or null when there is no such
 * active store.
 */
export async function loadPublicBestRoute(client, storeId, amount = PUBLIC_EXAMPLE_GBP, hasPage) {
  if (!isStoreId(storeId)) return null;
  const store = await readActiveStore(client, 'id', storeId);
  if (!store) return null;
  const { offers, routes } = await storeRoutes(client, store, amount);
  const result = publicRouteResult({ store, routes, amount });
  return typeof hasPage === 'function' ? { ...result, has_page: Boolean(hasPage(offers)) } : result;
}
