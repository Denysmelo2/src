import { useMemo } from 'react';
import { useStoreOffers, useMilesPrograms, useCuratedStrategies } from '@/hooks/useCatalog';
import { usePlatformReferrals } from '@/hooks/usePlatformReferrals';
import { bestRouteForStore } from '@/lib/bestRoute';

/**
 * The best route of one store for a visitor with no account (landing
 * page, handover 17/12/2026 part B). Same engine and data as /compare
 * (lib/bestRoute.js), with what a new trial user gets: stacks included,
 * no saved card, no wallet filter, and no student routes (student offers
 * never show links or codes outside the app). -> { best, routes, loading }.
 */
export function usePublicBestRoute(store, amount) {
  const storeId = store?.id || null;
  const offers = useStoreOffers(storeId);
  const { programs: milesPrograms } = useMilesPrograms();
  const { strategies: curatedStrategies, loading: curatedLoading } = useCuratedStrategies(storeId, store?.category || null);
  // Referral links feed the route's "Open" button, as on /compare.
  const refVersion = usePlatformReferrals();

  const loading = Boolean(storeId) && (offers.loading || curatedLoading);
  const result = useMemo(() => {
    if (!storeId || loading) return { best: null, routes: [] };
    return bestRouteForStore({
      store,
      amount,
      offers,
      milesPrograms,
      curatedStrategies,
      userWallet: null,
      includeStacks: true,
      isStudent: false,
      bestCard: null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, loading, amount, offers, milesPrograms, curatedStrategies, refVersion]);

  return { ...result, loading };
}
