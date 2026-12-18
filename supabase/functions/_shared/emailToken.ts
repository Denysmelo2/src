// Signed links to switch an email off without signing in (handover
// 11/12/2026 (c), task 3; RFC 8058 one-click).
//
// token = base64url(HMAC-SHA256(secret, "<user_id>.<section>")), section
// one of 'favourites' | 'student' | 'all', or 'alert:<alert id>' (0068:
// "Turn off this alert" in a rate-alert email switches that alert off). The secret is the Edge
// Function secret EMAIL_UNSUBSCRIBE_SECRET, used for nothing else. A token
// only switches emails OFF, for one user and one section, so it has no
// expiry: an old email's link must keep working.
//
// Web Crypto only (Deno and Node 22 both have it): tests/dailyEmail.test.js
// runs this file under plain Node.

export const SECTIONS = ['favourites', 'student', 'all'] as const;
export type EmailSection = (typeof SECTIONS)[number];
export type Section = EmailSection | `alert:${string}`;

const enc = new TextEncoder();

function b64url(bytes: ArrayBuffer): string {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 'alert:<id>' for one rate alert (0068). */
export const alertSection = (alertId: string): Section => `alert:${String(alertId).toLowerCase()}`;

/** The alert id of an 'alert:<id>' section, or null. */
export function alertIdOf(s: unknown): string | null {
  const m = /^alert:(.+)$/.exec(String(s ?? ''));
  return m && UUID.test(m[1]) ? m[1].toLowerCase() : null;
}

export function isSection(s: unknown): s is Section {
  return typeof s === 'string' && ((SECTIONS as readonly string[]).includes(s) || alertIdOf(s) != null);
}

/** The token for one user and one section. */
export async function signUnsubscribe(secret: string, userId: string, section: Section): Promise<string> {
  if (!secret) throw new Error('EMAIL_UNSUBSCRIBE_SECRET is not set');
  return hmac(secret, `${String(userId).toLowerCase()}.${section}`);
}

/** Does `token` switch `section` off for `userId`? Constant-time compare. */
export async function verifyUnsubscribe(secret: string, userId: string, section: string, token: string): Promise<boolean> {
  if (!secret || !UUID.test(String(userId || '')) || !isSection(section) || !token) return false;
  const want = await hmac(secret, `${String(userId).toLowerCase()}.${section}`);
  if (want.length !== token.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

/** The query string of an unsubscribe link: u, s, t. */
export async function unsubscribeQuery(secret: string, userId: string, section: Section): Promise<string> {
  const t = await signUnsubscribe(secret, userId, section);
  return `u=${encodeURIComponent(userId)}&s=${section}&t=${t}`;
}

/** What each section switches off in user_notification_prefs. 'all' also
 *  turns the master switch off (0066: daily_email_enabled, the only one the
 *  recipient list reads) and rate-alert emails (0068). Emails since 0066
 *  only link 'student' and 'all'; 'favourites' links in older emails still
 *  work (see email-unsubscribe). An 'alert:<id>' section changes no
 *  preference: email-unsubscribe switches that one alert off. */
export function prefsOff(section: Section): Record<string, boolean> {
  if (section === 'favourites') return { favourites_email_enabled: false, boost_email_enabled: false };
  if (section === 'student') return { student_email_enabled: false };
  if (section !== 'all') return {};
  return {
    daily_email_enabled: false,
    favourites_email_enabled: false,
    boost_email_enabled: false,
    student_email_enabled: false,
    rate_alert_email_enabled: false,
  };
}
