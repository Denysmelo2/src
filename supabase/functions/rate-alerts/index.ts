// rate-alerts — "Alert me when Boots pays 8% or more" (handover
// docs/HANDOVER_CLAUDE_CODE_2026-12-18d-alerta-de-taxa.md; src 0068).
//
// pg_cron 'rate-alerts-daily' calls this at 07:30 London, after the 07:15
// photo of every rate (0067). For every active alert (rpc
// list_rate_alerts) it reads today's rate (rpc store_best_rates: active
// offers read in the last 30 days, retired platforms out) and applies the
// rule in ./alerts.ts: one email per rise, quiet while the rate stays
// above, armed again when it drops below. One email per person with every
// alert of theirs that went off; subscriber and free versions.
//
// Rules:
//   * every email can be switched off without signing in: "Turn off this
//     alert" (signed link, section alert:<id>), "Turn off all emails"
//     (section all, which also turns rate-alert emails off) and the
//     List-Unsubscribe header (RFC 8058 one-click);
//   * an alert is marked as "above" only once its email is sent: a failed
//     send tries again the next day;
//   * log: boost_digest_log, kind 'rate_alert', version 'pro' | 'free';
//   * the summary warns when today's rate-alert emails plus the daily
//     email's candidates pass 80: Resend's free plan sends 100 a day.
//
// Auth model: verify_jwt=false (pg_cron / pg_net carry no JWT). We require
// X-Internal-Key OR the service-role key in Authorization, as
// daily-boost-digest. Anonymous traffic is rejected.
//
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (set by Supabase),
// RESEND_API_KEY, EMAIL_FROM, EMAIL_UNSUBSCRIBE_SECRET (the same values as
// on daily-boost-digest), INTERNAL_SYNC_KEY optional.
//
// Query params:
//   dry_run=1   — builds every email and logs it (status 'dry_run') but
//                 sends nothing and changes no alert; returns the subjects.
//   user_id=<u> — only that user (debugging).

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { planAlerts, renderAlertEmail, type AlertRow, type RateRow } from './alerts.ts';
import { unsubscribeQuery, alertSection } from '../_shared/emailToken.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') || 'SnapGain <noreply@snapgain.uk>';
const INTERNAL_SYNC_KEY = Deno.env.get('INTERNAL_SYNC_KEY');
const UNSUB_SECRET = Deno.env.get('EMAIL_UNSUBSCRIBE_SECRET') || '';
const APP_URL = Deno.env.get('APP_URL') || 'https://snapgain.uk';
const VOLUME_WARNING = 80; // Resend's free plan: 100 emails a day

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function isAuthorized(req: Request): boolean {
  const internal = req.headers.get('x-internal-key');
  if (INTERNAL_SYNC_KEY && internal === INTERNAL_SYNC_KEY) return true;
  const auth = req.headers.get('authorization') || '';
  return auth === `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function links(userId: string, alertIds: string[]) {
  const page = (q: string) => `${APP_URL}/email/unsubscribe?${q}`;
  const all = await unsubscribeQuery(UNSUB_SECRET, userId, 'all');
  const alertOff: Record<string, string> = {};
  for (const id of alertIds) alertOff[id] = page(await unsubscribeQuery(UNSUB_SECRET, userId, alertSection(id)));
  return {
    manage: `${APP_URL}/alerts#rate-alerts`,
    all: page(all),
    alertOff,
    oneClick: `${SUPABASE_URL}/functions/v1/email-unsubscribe?${all}`,
  };
}

async function sendViaResend(p: { to: string; subject: string; html: string; text: string; oneClick: string }) {
  if (!RESEND_API_KEY) throw new Error('RESEND_API_KEY not configured');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: p.to,
      subject: p.subject,
      html: p.html,
      text: p.text,
      headers: {
        'List-Unsubscribe': `<${p.oneClick}>, <mailto:support@snapgain.uk?subject=unsubscribe%20emails>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
  return await res.json();
}

async function log(userId: string, status: string, count: number, extra: Record<string, unknown> = {}) {
  const { error } = await supabase.from('boost_digest_log').insert({
    user_id: userId,
    sent_at: new Date().toISOString(),
    event_count: count,
    since: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    status,
    kind: 'rate_alert',
    ...extra,
  });
  if (error) console.error(`boost_digest_log (${status}):`, error.message);
}

Deno.serve(async (req) => {
  if (!isAuthorized(req)) return new Response('Unauthorized', { status: 401 });
  const url = new URL(req.url);
  const dryRun = url.searchParams.get('dry_run') === '1';
  const onlyUser = url.searchParams.get('user_id');

  if (!UNSUB_SECRET) return json(500, { ok: false, error: 'EMAIL_UNSUBSCRIBE_SECRET is not set: nothing sent.' });

  const { data, error } = await supabase.rpc('list_rate_alerts');
  if (error) return json(500, { ok: false, error: error.message });
  let alerts = (data || []) as AlertRow[];
  if (onlyUser) alerts = alerts.filter((a) => a.user_id === onlyUser);

  const storeIds = [...new Set(alerts.map((a) => a.store_id))];
  let rates: RateRow[] = [];
  if (storeIds.length) {
    const r = await supabase.rpc('store_best_rates', { p_store_ids: storeIds });
    if (r.error) return json(500, { ok: false, error: r.error.message });
    rates = (r.data || []) as RateRow[];
  }

  const plan = planAlerts(alerts, rates);

  // Today's total: the daily email's candidates (11:00) plus these.
  const { data: daily } = await supabase.rpc('list_daily_email_recipients');
  const dailyCount = (daily || []).length;
  const total = dailyCount + plan.emails.length;

  const summary: Record<string, unknown> = {
    alerts: alerts.length,
    emails: plan.emails.length,
    fired: plan.emails.reduce((n, e) => n + e.fired.length, 0),
    rearmed: plan.rearm.length,
    emails_off: plan.emailsOff,
    not_counted_free_limit: plan.notCounted,
    sent: 0,
    failed: 0,
    dry_run: dryRun,
    ...(total > VOLUME_WARNING
      ? { warning: `${plan.emails.length} rate-alert emails + ${dailyCount} daily-email candidates = ${total}: Resend's free plan sends 100 emails a day. Time to change plan.` }
      : {}),
  };
  const previews: Array<{ user_id: string; version: string; subject: string; alerts: number }> = [];

  for (const e of plan.emails) {
    const l = await links(e.userId, e.fired.map((f) => f.alertId));
    const email = renderAlertEmail({ userName: e.name, version: e.version, fired: e.fired, appUrl: APP_URL, links: l });
    if (dryRun) {
      await log(e.userId, 'dry_run', e.fired.length, { version: e.version });
      previews.push({ user_id: e.userId, version: e.version, subject: email.subject, alerts: e.fired.length });
      summary.sent = (summary.sent as number) + 1;
      continue;
    }
    try {
      const { id } = await sendViaResend({ to: e.email, ...email, oneClick: l.oneClick });
      await log(e.userId, 'sent', e.fired.length, { provider_message_id: id, version: e.version });
      const now = new Date().toISOString();
      for (const f of e.fired) {
        const { error: upErr } = await supabase
          .from('user_rate_alerts')
          .update({ is_above: true, last_triggered_at: now, last_triggered_rate: f.today.rate })
          .eq('id', f.alertId);
        if (upErr) console.error('mark above:', upErr.message);
      }
      summary.sent = (summary.sent as number) + 1;
    } catch (err) {
      await log(e.userId, 'failed', e.fired.length, { version: e.version, error: err instanceof Error ? err.message : String(err) });
      summary.failed = (summary.failed as number) + 1;
    }
  }

  // Below the level again: armed for the next rise.
  if (!dryRun && plan.rearm.length) {
    const { error: reErr } = await supabase.from('user_rate_alerts').update({ is_above: false }).in('id', plan.rearm);
    if (reErr) console.error('re-arm:', reErr.message);
  }

  return json(200, { ok: true, summary, ...(dryRun ? { previews } : {}) });
});
