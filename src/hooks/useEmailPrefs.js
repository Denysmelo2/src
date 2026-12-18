import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { emailPrefsFrom } from '@/lib/emailPrefs';

const FULL = 'daily_email_enabled, daily_email_scope, boost_email_enabled, favourites_email_enabled, student_email_enabled, daily_email_prompt_dismissed_at';
const BEFORE_0066 = 'boost_email_enabled, favourites_email_enabled, student_email_enabled, daily_email_prompt_dismissed_at';
const NEW_0066 = ['daily_email_enabled', 'daily_email_scope'];

/**
 * The daily email's switches for the signed-in user (src 0057;
 * lib/emailPrefs.js). Before 0066 the master switch and the scope are
 * missing; before 0057 only boost_email_enabled is read.
 * -> { prefs, loading, save(patch) } ; save returns an error or null.
 */
export function useEmailPrefs() {
  const { user } = useAuth();
  const [row, setRow] = useState(undefined);

  useEffect(() => {
    let alive = true;
    if (!user) {
      setRow(undefined);
      return undefined;
    }
    (async () => {
      let res = await supabase.from('user_notification_prefs').select(FULL).eq('user_id', user.id).maybeSingle();
      if (res.error) {
        res = await supabase.from('user_notification_prefs').select(BEFORE_0066).eq('user_id', user.id).maybeSingle();
      }
      if (res.error) {
        res = await supabase.from('user_notification_prefs').select('boost_email_enabled').eq('user_id', user.id).maybeSingle();
      }
      if (alive) setRow(res.error ? null : res.data || null);
    })();
    return () => {
      alive = false;
    };
  }, [user]);

  const save = useCallback(
    async (patch) => {
      if (!user) return new Error('not signed in');
      const before = row;
      setRow((r) => ({ ...(r || {}), ...patch }));
      let { error } = await supabase
        .from('user_notification_prefs')
        .upsert({ user_id: user.id, ...patch }, { onConflict: 'user_id' });
      // Before src 0066 the master switch and the scope are missing.
      if (error && NEW_0066.some((k) => k in patch)) {
        const older = Object.fromEntries(Object.entries(patch).filter(([k]) => !NEW_0066.includes(k)));
        ({ error } = await supabase
          .from('user_notification_prefs')
          .upsert({ user_id: user.id, ...older }, { onConflict: 'user_id' }));
      }
      // Before src 0057 the new columns are missing: keep the old switch.
      if (error && 'boost_email_enabled' in patch) {
        ({ error } = await supabase
          .from('user_notification_prefs')
          .upsert({ user_id: user.id, boost_email_enabled: patch.boost_email_enabled }, { onConflict: 'user_id' }));
      }
      if (error) setRow(before);
      return error || null;
    },
    [user, row]
  );

  return { prefs: row === undefined ? null : emailPrefsFrom(row), loading: row === undefined, save };
}
