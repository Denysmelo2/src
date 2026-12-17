import { useMemo } from 'react';
import { useStoreOffers, useMilesPrograms, useCuratedStrategies } from '@/hooks/useCatalog';
import { useUserWallet, useBestCard } from '@/hooks/useUserState';
import { useWalletOnlyPref } from '@/hooks/useUserPrefs';
import { useSubscription } from '@/hooks/useSubscription';
import { usePlatformReferrals } from '@/hooks/usePlatformReferrals';
import { buildWalletFilter } from '@/lib/walletFilter';
import { bestRouteForStore } from '@/lib/bestRoute';

/**
 * The best route of one store for the signed-in user, with exactly what
 * /compare uses: the store's offers, curated strategies, miles
 * programmes, the wallet-only setting, the best saved card, stacks for
 * subscribers and admins, student routes for "I'm a student"
 * (lib/bestRoute.js). -> { best, routes, loading }.
 */
export function useBestRoute(store, amount) {
  const storeId = store?.id || null;
  const offers = useStoreOffers(storeId);
  const { programs: milesPrograms } = useMilesPrograms();
  const { strategies: curatedStrategies, loading: curatedLoading } = useCuratedStrategies(storeId, store?.category || null);
  const wallet = useUserWallet();
  const bestCard = useBestCard(wallet.cards);
  const { walletOnly } = useWalletOnlyPref();
  const { isPremium, isAdmin, isStudent } = useSubscription();
  // Referral links feed the route steps, as on /compare.
  const refVersion = usePlatformReferrals();
  const userWallet = useMemo(() => buildWalletFilter({ walletOnly, wallet }), [walletOnly, wallet]);

  const loading = Boolean(storeId) && (offers.loading || curatedLoading);
  const result = useMemo(() => {
    if (!storeId || loading) return { best: null, routes: [] };
    return bestRouteForStore({
      store,
      amount,
      offers,
      milesPrograms,
      curatedStrategies,
      userWallet,
      includeStacks: isPremium || isAdmin,
      isStudent,
      bestCard,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, loading, amount, offers, milesPrograms, curatedStrategies, userWallet, isPremium, isAdmin, isStudent, bestCard, refVersion]);

  return { ...result, loading };
}
