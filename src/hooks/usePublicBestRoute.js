import { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';

/**
 * The best route of one store for a visitor with no account (landing
 * page, handover 17/12/2026 part B), from the public-best-route Edge
 * Function: since 0062 the browser can't read the offer tables without a
 * login. The function runs the /compare engine (lib/publicBestRoute.js)
 * and sends back only this store's best route.
 * -> { route: { title, steps, display, pct, openUrl, openLabel } | null,
 *      others: 0..3, loading, failed }.
 */
export function usePublicBestRoute(store) {
  const storeId = store?.id || null;
  const [state, setState] = useState({ route: null, others: 0, loading: Boolean(storeId), failed: false });

  useEffect(() => {
    if (!storeId) {
      setState({ route: null, others: 0, loading: false, failed: false });
      return undefined;
    }
    let alive = true;
    setState({ route: null, others: 0, loading: true, failed: false });
    supabase.functions
      .invoke('public-best-route', { body: { store_id: storeId } })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error || !data) {
          console.warn('[usePublicBestRoute]', error?.message || 'no data');
          setState({ route: null, others: 0, loading: false, failed: true });
          return;
        }
        setState({ route: data.route || null, others: Number(data.others) || 0, loading: false, failed: false });
      })
      .catch((err) => {
        if (!alive) return;
        console.warn('[usePublicBestRoute]', err?.message || err);
        setState({ route: null, others: 0, loading: false, failed: true });
      });
    return () => {
      alive = false;
    };
  }, [storeId]);

  return state;
}
