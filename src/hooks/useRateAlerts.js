import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { trackEvent } from '@/lib/observability';

/**
 * The signed-in person's rate alerts (src 0068): my_rate_alerts() gives
 * each with its store and today's rate (no platform). Adding, changing and
 * removing go straight to user_rate_alerts (RLS: own rows only; the
 * database enforces 1 alert free / 20 subscriber).
 * -> { alerts, loading, failed, add, change, remove, reload }
 *    add / change / remove return the Supabase error or null.
 */
export function useRateAlerts() {
  const { user } = useAuth();
  const [state, setState] = useState({ alerts: [], loading: Boolean(user), failed: false });

  const reload = useCallback(async () => {
    if (!user) {
      setState({ alerts: [], loading: false, failed: false });
      return;
    }
    const { data, error } = await supabase.rpc('my_rate_alerts');
    if (error) {
      // Before 0068 the function is missing: no alerts, no form errors.
      console.warn('[useRateAlerts]', error.message);
      setState({ alerts: [], loading: false, failed: true });
      return;
    }
    setState({ alerts: data || [], loading: false, failed: false });
  }, [user]);

  useEffect(() => {
    setState((s) => ({ ...s, loading: Boolean(user) }));
    reload();
  }, [reload, user]);

  const add = useCallback(
    async ({ storeId, kind, threshold }) => {
      if (!user) return { message: 'Sign in to set an alert.' };
      const { error } = await supabase
        .from('user_rate_alerts')
        .insert({ user_id: user.id, store_id: storeId, kind, threshold });
      if (!error) {
        trackEvent('rate_alert_created', { kind, store_id: storeId });
        await reload();
      }
      return error || null;
    },
    [user, reload]
  );

  const change = useCallback(
    async (id, patch) => {
      const allowed = {};
      if (patch.threshold !== undefined) allowed.threshold = patch.threshold;
      if (patch.is_active !== undefined) allowed.is_active = patch.is_active;
      const { error } = await supabase.from('user_rate_alerts').update(allowed).eq('id', id);
      if (!error) await reload();
      return error || null;
    },
    [reload]
  );

  const remove = useCallback(
    async (alert) => {
      const { error } = await supabase.from('user_rate_alerts').delete().eq('id', alert.id);
      if (!error) {
        trackEvent('rate_alert_deleted', { kind: alert.kind, store_id: alert.store_id });
        await reload();
      }
      return error || null;
    },
    [reload]
  );

  return { ...state, add, change, remove, reload };
}
