import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { trackEvent } from '@/lib/observability';
import { deviceName, subscriptionRow, urlBase64ToUint8Array } from '@/lib/pushState';
import { pushSupported } from '@/lib/pwa';

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY || '';

/** This browser's service worker, registering it when needed (dev). */
async function registration() {
  let reg = await navigator.serviceWorker.getRegistration();
  if (!reg) reg = await navigator.serviceWorker.register('/sw.js');
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error('The service worker did not start.')), 10000)),
  ]);
}

/**
 * Phone alerts for the signed-in person (src 0070): this device's state,
 * every device with alerts on (push_subscriptions), the two switches
 * (user_notification_prefs) and the actions.
 * -> { ready, loading, permission, subscribed, devices, thisEndpoint, prefs,
 *      turnOn, removeDevice, sendTest, setPref }
 *    ready is false without VITE_VAPID_PUBLIC_KEY or before 0070.
 */
export function usePush() {
  const { user } = useAuth();
  const supported = pushSupported();
  const [permission, setPermission] = useState(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const [thisEndpoint, setThisEndpoint] = useState(null);
  const [devices, setDevices] = useState([]);
  const [prefs, setPrefs] = useState({ push_boost_enabled: true, push_rate_alert_enabled: true });
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const [d, p] = await Promise.all([
      supabase
        .from('push_subscriptions')
        .select('id, endpoint, user_agent, created_at, last_success_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('user_notification_prefs')
        .select('push_boost_enabled, push_rate_alert_enabled')
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);
    if (d.error) {
      setMissing(true); // before 0070
    } else {
      setDevices(d.data || []);
    }
    if (!p.error && p.data) setPrefs(p.data);
    if (supported) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        setThisEndpoint(sub?.endpoint || null);
      } catch {
        setThisEndpoint(null);
      }
    }
    setLoading(false);
  }, [user, supported]);

  useEffect(() => {
    load();
  }, [load]);

  /** Must run straight from a tap (iPhone asks only then). -> message or null */
  const turnOn = useCallback(async () => {
    if (!user || !supported || !VAPID_PUBLIC_KEY) return 'This browser can’t show alerts.';
    const perm = await Notification.requestPermission();
    setPermission(perm);
    if (perm !== 'granted') {
      trackEvent('push_denied', { device: deviceName(navigator.userAgent) });
      return perm === 'denied' ? null : 'Alerts were not allowed. Tap Turn on to try again.';
    }
    try {
      const reg = await registration();
      const key = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
      let sub;
      try {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      } catch (e) {
        // An old subscription made with another key: replace it.
        const old = await reg.pushManager.getSubscription();
        if (!old) throw e;
        await old.unsubscribe();
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      }
      const row = subscriptionRow(user.id, sub.toJSON(), navigator.userAgent);
      if (!row) return 'Could not turn alerts on. Please try again.';
      const { error } = await supabase.from('push_subscriptions').insert(row);
      if (error) {
        if (error.hint === 'push_device_limit') return error.message;
        return 'Could not turn alerts on. Please try again.';
      }
      trackEvent('push_enabled', { device: deviceName(navigator.userAgent) });
      await load();
      return null;
    } catch {
      return 'Could not turn alerts on. Please try again.';
    }
  }, [user, supported, load]);

  const removeDevice = useCallback(
    async (device) => {
      const { error } = await supabase.from('push_subscriptions').delete().eq('id', device.id);
      if (error) return 'Could not remove it. Please try again.';
      if (device.endpoint && device.endpoint === thisEndpoint) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          const sub = reg ? await reg.pushManager.getSubscription() : null;
          if (sub) await sub.unsubscribe();
        } catch {
          // The row is gone: nothing is sent to it any more.
        }
      }
      trackEvent('push_device_removed', {});
      await load();
      return null;
    },
    [thisEndpoint, load]
  );

  /** -> { ok, text } */
  const sendTest = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke('push-notify', { body: { test: true } });
    if (error) {
      let text = 'Could not send the test. Please try again.';
      try {
        const body = await error.context?.json?.();
        if (body?.error) text = body.error;
      } catch {
        // keep the default text
      }
      return { ok: false, text };
    }
    trackEvent('push_test', {});
    await load();
    return data?.sent
      ? { ok: true, text: `Sent to ${data.sent} device${data.sent === 1 ? '' : 's'}. It can take a few seconds.` }
      : { ok: false, text: 'No device took the test. Remove it and turn alerts on again.' };
  }, [load]);

  const setPref = useCallback(
    async (patch) => {
      if (!user) return 'Not signed in.';
      const before = prefs;
      setPrefs((p) => ({ ...p, ...patch }));
      const { error } = await supabase
        .from('user_notification_prefs')
        .upsert({ user_id: user.id, ...patch }, { onConflict: 'user_id' });
      if (error) {
        setPrefs(before);
        return 'Could not save. Please try again.';
      }
      return null;
    },
    [user, prefs]
  );

  const subscribed = Boolean(thisEndpoint && devices.some((d) => d.endpoint === thisEndpoint));

  return {
    ready: Boolean(VAPID_PUBLIC_KEY) && !missing,
    loading,
    supported,
    permission,
    subscribed,
    devices,
    thisEndpoint,
    prefs,
    turnOn,
    removeDevice,
    sendTest,
    setPref,
  };
}
