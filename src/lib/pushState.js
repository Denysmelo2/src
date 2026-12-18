// Phone alerts on the site (handover 18/12/2026 (e); src 0070): which
// state the "Get alerts on your phone" card is in, and the small helpers
// it needs. Pure: tests/pushCard.test.js.

/** iPhone / iPad (iPadOS says "Macintosh" but has touch). */
export function isIosDevice(userAgent = '', maxTouchPoints = 0, platform = '') {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  return /Mac/i.test(platform || userAgent) && maxTouchPoints > 1;
}

/**
 * The card's state:
 *   'ios_install' — iPhone/iPad in Safari, not added to the Home Screen
 *                   yet: alerts only work once it is (show the steps);
 *   'unsupported' — this browser can't do push;
 *   'denied'      — the person said no: explain how to allow it again;
 *   'on'          — this device has alerts on;
 *   'off'         — can be turned on (the "Turn on" button).
 */
export function pushCardState({ supported, ios, standalone, permission, subscribed }) {
  if (ios && !standalone) return 'ios_install';
  if (!supported) return 'unsupported';
  if (permission === 'denied') return 'denied';
  if (subscribed && permission === 'granted') return 'on';
  return 'off';
}

/** "iPhone", "iPad", "Android" or "Computer" (same as _shared/pushRules.ts). */
export function deviceName(userAgent) {
  const ua = String(userAgent || '');
  if (/iPhone|iPod/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  return 'Computer';
}

/** The VAPID public key (base64url) as pushManager.subscribe wants it. */
export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** A PushSubscription's JSON -> the row for push_subscriptions, or null. */
export function subscriptionRow(userId, json, userAgent) {
  const endpoint = json?.endpoint;
  const p256dh = json?.keys?.p256dh;
  const auth = json?.keys?.auth;
  if (!userId || typeof endpoint !== 'string' || !endpoint.startsWith('https://') || !p256dh || !auth) return null;
  return { user_id: userId, endpoint, p256dh, auth, user_agent: String(userAgent || '').slice(0, 512) || null };
}

/** The `from` of a tap on a notice (?from=push, push_rate_alert, push_test), or null. */
export function pushClickFrom(search) {
  const from = new URLSearchParams(search || '').get('from') || '';
  return /^push(_|$)/.test(from) ? from : null;
}
