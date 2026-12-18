import { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { daysSinceStart, groupSeries, londonToday } from '@/lib/rateHistory';

/**
 * A store's rate history since June (handover 18/12/2026), from the
 * database function store_rate_history (migration 0064). One call covers
 * both periods; the page cuts "90 days" out of it.
 * -> { sources (lib/rateHistory.js groupSeries), today, loading, failed }.
 */
export function useStoreRateHistory(storeId) {
  const [state, setState] = useState({ sources: [], today: londonToday(), loading: Boolean(storeId), failed: false });

  useEffect(() => {
    const today = londonToday();
    if (!storeId) {
      setState({ sources: [], today, loading: false, failed: false });
      return undefined;
    }
    let alive = true;
    setState({ sources: [], today, loading: true, failed: false });
    supabase
      .rpc('store_rate_history', { p_store_id: storeId, p_days: daysSinceStart(today) })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) {
          console.warn('[useStoreRateHistory]', error.message);
          setState({ sources: [], today, loading: false, failed: true });
          return;
        }
        setState({ sources: groupSeries(data || []), today, loading: false, failed: false });
      });
    return () => {
      alive = false;
    };
  }, [storeId]);

  return state;
}
