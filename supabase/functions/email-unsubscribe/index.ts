// email-unsubscribe — switch a daily-email section off without signing in
// (handover 11/12/2026 (c), task 3).
//
// POST ?u=<user_id>&s=<favourites|student|all|alert:<id>>&t=<token>
//   * RFC 8058 one-click: the List-Unsubscribe header of every daily email
//     points here (s=all); mail apps POST "List-Unsubscribe=One-Click";
//   * the site's /email/unsubscribe page (the links in the email) shows a
//     confirmation and POSTs here when the button is pressed. A GET only
//     says what a POST would do: link scanners open links, and must not
//     switch anything off.
// Since 0066, s=all also turns the master switch (daily_email_enabled)
// off; s=favourites (older emails only) turns it off when the student
// section is off too. Since 0068, s=alert:<id> ("Turn off this alert" in a
// rate-alert email) switches that one alert off, and s=all switches
// rate-alert emails off as well.
// The token (../_shared/emailToken.ts) is an HMAC of user id and section
// with EMAIL_UNSUBSCRIBE_SECRET; it can only switch emails OFF.
//
// verify_jwt = false (deploy with --no-verify-jwt): the person is not
// signed in; the token is the proof.
//
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (set by Supabase),
// EMAIL_UNSUBSCRIBE_SECRET (the same value as on daily-boost-digest).

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { verifyUnsubscribe, prefsOff, isSection, alertIdOf } from '../_shared/emailToken.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SECRET = Deno.env.get('EMAIL_UNSUBSCRIBE_SECRET') || '';

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Any origin: the signed token is what allows the change, not the page
// that sends it (the site, a Vercel preview, or a mail app's one-click).
const cors = (_req: Request) => ({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
});

const json = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors(req) } });

const WHAT: Record<string, string> = {
  favourites: 'favourites emails',
  student: 'student discount emails',
  all: 'all SnapGain emails',
  alert: 'this rate alert',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  const url = new URL(req.url);
  const u = url.searchParams.get('u') || '';
  const s = url.searchParams.get('s') || '';
  const t = url.searchParams.get('t') || '';
  if (!SECRET) return json(req, 500, { ok: false, error: 'not configured' });
  const valid = await verifyUnsubscribe(SECRET, u, s, t);
  if (!valid || !isSection(s)) return json(req, 400, { ok: false, error: 'This link is not valid. Switch emails off in Settings, or email support@snapgain.uk.' });
  const alertId = alertIdOf(s);
  const what = alertId ? WHAT.alert : WHAT[s];

  if (req.method === 'GET') {
    // A GET never changes anything (link scanners).
    return json(req, 200, { ok: true, section: s, what, done: false });
  }
  if (req.method !== 'POST') return json(req, 405, { ok: false, error: 'method not allowed' });

  if (alertId) {
    // One rate alert off (0068). Already removed: nothing left to switch off.
    const { error } = await supabase
      .from('user_rate_alerts')
      .update({ is_active: false })
      .eq('id', alertId)
      .eq('user_id', u.toLowerCase());
    if (error) return json(req, 500, { ok: false, error: 'Could not save. Please try again, or email support@snapgain.uk.' });
    return json(req, 200, { ok: true, section: s, what, done: true });
  }

  const { error } = await supabase
    .from('user_notification_prefs')
    .upsert({ user_id: u.toLowerCase(), ...prefsOff(s), updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) return json(req, 500, { ok: false, error: 'Could not save. Please try again, or email support@snapgain.uk.' });
  if (s === 'favourites') {
    // A link from an email sent before 0066 ("Turn off favourites emails",
    // or the free email's "Turn off these emails"): with the student
    // section off as well, nothing is left, so the email stops, as it
    // would have then.
    const { error: e2 } = await supabase
      .from('user_notification_prefs')
      .update({ daily_email_enabled: false })
      .eq('user_id', u.toLowerCase())
      .eq('student_email_enabled', false);
    if (e2) return json(req, 500, { ok: false, error: 'Could not save. Please try again, or email support@snapgain.uk.' });
  }
  return json(req, 200, { ok: true, section: s, what, done: true });
});
