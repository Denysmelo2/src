import { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { daysSinceStart, groupSeries, londonToday } from '@/lib/rateHistory';

/**
 * A store's rate history since June (handover 18/12/2026), from the
 * database function store_rate_history (migrations 0064, 0065, 0067). One
 * call covers both periods; the page cuts "90 days" out of it.
 * firstPhotoDay: the first day of the daily photo (rate_snapshots, 0067),
 * for the note under the chart; null before the first photo or before
 * 0067 is applied.
 * -> { sources (lib/rateHistory.js groupSeries), today, firstPhotoDay, loading, failed }.
 */
export function useStoreRateHistory(storeId) {
  const [state, setState] = useState({ sources: [], today: londonToday(), firstPhotoDay: null, loading: Boolean(storeId), failed: false });

  useEffect(() => {
    const today = londonToday();
    if (!storeId) {
      setState({ sources: [], today, firstPhotoDay: null, loading: false, failed: false });
      return undefined;
    }
    let alive = true;
    setState({ sources: [], today, firstPhotoDay: null, loading: true, failed: false });
    Promise.all([
      supabase.rpc('store_rate_history', { p_store_id: storeId, p_days: daysSinceStart(today) }),
      // Before 0067 the table is missing: the note keeps its old wording.
      supabase.from('rate_snapshots').select('day').order('day', { ascending: true }).limit(1),
    ]).then(([{ data, error }, first]) => {
      if (!alive) return;
      if (error) {
        console.warn('[useStoreRateHistory]', error.message);
        setState({ sources: [], today, firstPhotoDay: null, loading: false, failed: true });
        return;
      }
      const firstPhotoDay = (!first.error && first.data && first.data[0]?.day) || null;
      setState({ sources: groupSeries(data || []), today, firstPhotoDay, loading: false, failed: false });
    });
    return () => {
      alive = false;
    };
  }, [storeId]);

  return state;
}
