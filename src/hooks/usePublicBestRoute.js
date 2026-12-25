import { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { readPublicAnswer } from '@/lib/publicRoute';

const EMPTY = { route: null, rank: null, locked: 0, hasPage: false, loading: false, failed: false };

/**
 * The best route of one store for a visitor with no account (landing
 * page, handover 17/12/2026 part B), from the public-best-route Edge
 * Function: since 0062 the browser can't read the offer tables without a
 * login. The function runs the /compare engine (lib/publicBestRoute.js)
 * and sends back one route of this store: the 3rd best without NX, with
 * the better ones only counted (handover 18/12/2026 f).
 * -> { route: { title, steps, display, pct, openUrl, openLabel } | null,
 *      rank (of the route shown), locked: 0..2, hasPage (the store has a
 *      public page, /cashback/:slug), loading, failed }.
 */
export function usePublicBestRoute(store) {
  const storeId = store?.id || null;
  const [state, setState] = useState({ ...EMPTY, loading: Boolean(storeId) });

  useEffect(() => {
    if (!storeId) {
      setState(EMPTY);
      return undefined;
    }
    let alive = true;
    setState({ ...EMPTY, loading: true });
    supabase.functions
      .invoke('public-best-route', { body: { store_id: storeId } })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error || !data) {
          console.warn('[usePublicBestRoute]', error?.message || 'no data');
          setState({ ...EMPTY, failed: true });
          return;
        }
        setState({ ...EMPTY, ...readPublicAnswer(data) });
      })
      .catch((err) => {
        if (!alive) return;
        console.warn('[usePublicBestRoute]', err?.message || err);
        setState({ ...EMPTY, failed: true });
      });
    return () => {
      alive = false;
    };
  }, [storeId]);

  return state;
}
