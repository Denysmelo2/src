// Web Push: what to do with a device after a send (pure; src 0070).
// Shared by push-notify and rate-alerts; tests/pushNotify.test.js.

export type Notice = {
  title: string;
  body: string;
  /** Path on the site the tap opens, e.g. /store/boots?from=push. */
  url: string;
  /** Same tag replaces an older notice on the phone. */
  tag: string;
};

/** After 5 failures in a row a device is removed. */
export const MAX_FAILS = 5;

/**
 * The push service's answer -> what happens to the device:
 *   'ok'     — sent: last_success_at = now, fail_count = 0;
 *   'remove' — 404 / 410 (the subscription is gone), or the 5th failure
 *              in a row;
 *   'count'  — another error: fail_count + 1.
 */
export function afterSend(statusCode: number | null, failCount: number): 'ok' | 'remove' | 'count' {
  if (statusCode != null && statusCode >= 200 && statusCode < 300) return 'ok';
  if (statusCode === 404 || statusCode === 410) return 'remove';
  return (failCount || 0) + 1 >= MAX_FAILS ? 'remove' : 'count';
}

/** "iPhone", "iPad", "Android" or "Computer", from the device's user agent. */
export function deviceName(userAgent: string | null | undefined): string {
  const ua = String(userAgent || '');
  if (/iPhone|iPod/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  return 'Computer';
}
