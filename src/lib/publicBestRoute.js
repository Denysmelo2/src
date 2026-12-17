// The landing page's best route of one store, worked out on the server
// (Edge Function public-best-route, handover 17/12/2026 part B). Since
// 0062 a visitor with no login can't read the offer tables, so the
// function reads them with its own key and sends back only this store's
// best route and how many other routes there are.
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

/** The store columns the engine reads (as hooks/useCatalog.js useStoreSearch). */
const STORE_COLUMNS = 'id, slug, name, category, is_featured, logo_url, domain, in_nx_network';

/** How many other routes the page may say exist behind the blur (at most). */
export const PUBLIC_MAX_OTHERS = 3;

/**
 * What the function sends back for one store: { store: { id, slug, name },
 * amount, route: publicRouteView(...) or null, others: 0..3 }. No other
 * route's platforms or numbers leave the server.
 */
export function publicRouteResult({ store, best, routes, amount = PUBLIC_EXAMPLE_GBP }) {
  const route = publicRouteView(best, amount);
  const withMoney = (routes || []).filter((r) => Number(r?.gbpReturn) > 0).length;
  return {
    store: { id: store.id, slug: store.slug, name: store.name },
    amount,
    route,
    others: route ? Math.min(PUBLIC_MAX_OTHERS, Math.max(0, withMoney - 1)) : 0,
  };
}

/** Is `id` a store id the function should look up (a uuid)? */
export function isStoreId(id) {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

/**
 * Reads one active store and works out its public best route.
 * `client`: a Supabase client allowed to read the offers (service role).
 * -> publicRouteResult(...), or null when there is no such active store.
 */
export async function loadPublicBestRoute(client, storeId, amount = PUBLIC_EXAMPLE_GBP) {
  if (!isStoreId(storeId)) return null;
  const { data: store, error } = await client
    .from('stores')
    .select(STORE_COLUMNS)
    .eq('id', storeId)
    .eq('is_active', true)
    .maybeSingle();
  if (error) throw new Error(`stores: ${error.message}`);
  if (!store) return null;

  const [offers, curatedStrategies, milesPrograms, referralRows] = await Promise.all([
    fetchStoreOffers(client, store.id),
    fetchCuratedStrategies(client, store.id, store.category || null),
    fetchMilesPrograms(client),
    fetchPlatformReferralRows(client),
  ]);
  if (offers.error) throw new Error(`offers: ${offers.error.message || offers.error}`);
  // Links and referral codes for the "Open" button, as on /compare.
  if (referralRows) setPlatformReferrals(referralRows);

  const { best, routes } = bestRouteForStore({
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
  return publicRouteResult({ store, best, routes, amount });
}
