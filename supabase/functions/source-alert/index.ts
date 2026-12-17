// source-alert
//
// Emails the owner when a source that should update every day has not
// been verified for 26 hours. Quidco and Avios failed from 19/10/2026
// and nobody saw it for five days: the failure only showed in GitHub
// Actions (handover 23/10, section 1, item 3).
//
// Reads public.source_freshness() (migration 0040), the same numbers as
// ops.data_freshness on /admin. One email a day while anything is stale;
// nothing is sent when every watched source is fresh.
//
// Also (handover 17/12/2026c): when a source's weekly block test in
// public.source_probes (migration 0063) says 'open', one email says so
// ("A EverUp voltou a abrir para o robô"), and notified_at is stamped so
// the same result is not sent twice. The robot stays off until the
// owner says yes.
//
// Triggered by pg_cron once a day at 12:00 UK (job `source-stale-alert`),
// after the 03:00 and 04:30 runs through the Mac. Can also
// be called by hand with ?dry_run=1 to see the result without sending.
//
// Auth model (same as daily-boost-digest): verify_jwt=false because
// pg_cron / pg_net don't carry a JWT. We require X-Internal-Key OR the
// service-role key in Authorization. Anonymous traffic is rejected.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY, EMAIL_FROM   already set for the other emails
//   ALERT_EMAIL                  who gets the alert; several addresses
//                                separated by commas. Never in this repo.
//   INTERNAL_SYNC_KEY            optional, for manual calls

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') || 'SnapGain <noreply@snapgain.uk>';
const ALERT_EMAIL = Deno.env.get('ALERT_EMAIL') || '';
const INTERNAL_SYNC_KEY = Deno.env.get('INTERNAL_SYNC_KEY');
const APP_URL = Deno.env.get('APP_URL') || 'https://snapgain.uk';

// 26 hours (owner, 07/12/2026; was 48): the check runs at 12:00 and the
// night runs finish between 03:00 and 07:00, so one missed night leaves
// every Mac source 29-33 hours old at the next check. With 48 the email
// only came on the second day (the Mac runner was down 5-7/12/2026).
const STALE_HOURS = 26;

// Sources expected to update every day, as ops.data_freshness names them
// (`fonte`), with the run that updates each one. NX joined on 01/11/2026,
// the day its robot started writing (scraper #47); before that it only
// read, so it would always have looked stale. Picodi left on 03/11/2026,
// when it came off the 08:00 list (scraper #49, owner's call).
const WATCHED: Record<string, { label: string; run: string }> = {
  // The Mac run moved from 09:00 to 04:00 (owner, 22/11/2026), then to
  // 03:00 (26/11/2026, Quidco read whole). Both runs go through the Mac's
  // self-hosted runner since 24/11/2026.
  'nx rewards': { label: 'NX Rewards', run: '03:00 run through the Mac (member-scrape)' },
  quidco: { label: 'Quidco', run: '03:00 run through the Mac (member-scrape)' },
  'british airways avios': { label: 'Avios eStore', run: '03:00 run through the Mac (member-scrape)' },
  // Rakuten is back (handover 23/11/2026), read with the owner's account.
  rakuten: { label: 'Rakuten', run: '03:00 run through the Mac (member-scrape)' },
  // The Quidco gift-card shop, back on 28/11/2026 (owner): read after
  // Quidco in the same run. Deploy this once its first run has written.
  'quidco-giftcards': { label: 'Quidco Gift Cards', run: '03:00 run through the Mac (member-scrape)' },
  jamdoughnut: { label: 'JamDoughnut', run: '04:30 run through the Mac (scrape-daily)' },
  // Picodi is back since 14/12/2026 (handover "Picodi de volta"), read in
  // rotation: 40 stores a day, so its newest reading is always today and
  // this only fires if Picodi stops altogether.
  picodi: { label: 'Picodi', run: '04:30 run through the Mac (scrape-daily)' },
  // Cheddar is off since 21/11/2026: cheddar.me shows only marketing
  // "up to" rates (handover "taxas erradas", task 2; snapgain-scraper#62).
  // EverUp is off since 14/12/2026: its pages sit behind an AWS WAF
  // challenge from 12/12 (HTTP 202, x-amzn-waf-action: challenge), so the
  // robot stops before writing. Owner's decision: off for now, he will ask
  // EverUp for the data (src 0060; handover 14/12/2026).
  // Student discounts (handover 17/11/2026; table student_offers, 0045).
  studentbeans: { label: 'Student Beans', run: '04:30 run through the Mac (scrape-daily)' },
  unidays: { label: 'UNiDAYS', run: '04:30 run through the Mac (scrape-daily)' },
  // TOTUM (11/12/2026, src 0058/0059): last robot of the 03:00 member run.
  totum: { label: 'TOTUM', run: '03:00 run through the Mac (member-scrape)' },
};

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function isAuthorized(req: Request): boolean {
  const internal = req.headers.get('x-internal-key');
  if (INTERNAL_SYNC_KEY && internal === INTERNAL_SYNC_KEY) return true;
  const auth = req.headers.get('authorization') || '';
  return auth === `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`;
}

type FreshnessRow = {
  tabela: string;
  fonte: string;
  ofertas: number;
  ultima_verificacao: string | null;
};

type Stale = { label: string; run: string; last: string | null; hours: number | null; offers: number };

// A watched source is stale when its newest active offer is older than
// STALE_HOURS, or when it has no active offers at all.
export function findStale(rows: FreshnessRow[], now = Date.now()): Stale[] {
  const byFonte = new Map<string, FreshnessRow>();
  for (const r of rows) {
    const key = (r.fonte || '').toLowerCase();
    const prev = byFonte.get(key);
    if (!prev || (r.ultima_verificacao ?? '') > (prev.ultima_verificacao ?? '')) byFonte.set(key, r);
  }
  const stale: Stale[] = [];
  for (const [key, { label, run }] of Object.entries(WATCHED)) {
    const row = byFonte.get(key);
    const last = row?.ultima_verificacao ?? null;
    const hours = last ? Math.floor((now - new Date(last).getTime()) / 3_600_000) : null;
    if (hours === null || hours >= STALE_HOURS) {
      stale.push({ label, run, last, hours, offers: row?.ofertas ?? 0 });
    }
  }
  return stale.sort((a, b) => (b.hours ?? Infinity) - (a.hours ?? Infinity));
}

// Sources with a weekly block test (snapgain-scraper, EVERUP_PROBE=1).
const PROBED: Record<string, { label: string }> = {
  everup: { label: 'EverUp' },
};

type ProbeRow = {
  source: string;
  status: string;
  http_status: number | null;
  detail: string | null;
  checked_at: string;
  notified_at: string | null;
};

// Probes that say 'open' and have not been emailed since that result.
export function probesToNotify(rows: ProbeRow[]): ProbeRow[] {
  return rows.filter(
    (r) =>
      PROBED[r.source] &&
      r.status === 'open' &&
      (!r.notified_at || new Date(r.notified_at).getTime() < new Date(r.checked_at).getTime())
  );
}

function renderProbeEmail(open: ProbeRow[]): { subject: string; html: string; text: string } {
  const one = open.length === 1 ? PROBED[open[0].source].label : null;
  const subject = one
    ? `SnapGain: A ${one} voltou a abrir para o robô`
    : `SnapGain: ${open.map((r) => PROBED[r.source].label).join(', ')} voltaram a abrir para o robô`;
  const lines = open.map(
    (r) => `- ${PROBED[r.source].label}: teste de ${new Date(r.checked_at).toUTCString()}, ${r.detail ?? 'página com a taxa'}.`
  );
  const text = `O teste semanal pediu UMA página e ela respondeu com a taxa, sem bloqueio:\n\n${lines.join('\n')}\n\nO robô continua fora da lista diária. Ele só volta com o seu sim.\n\nVocê recebe este e-mail uma vez por resultado "open".`;
  const items = open
    .map(
      (r) => `<tr><td style="padding:10px 16px;border-bottom:1px solid #eee;font-size:14px;color:#333;line-height:20px;">
        <strong>${PROBED[r.source].label}</strong>: ${r.detail ?? 'página com a taxa'}<br>
        <span style="color:#777;">Teste de ${new Date(r.checked_at).toUTCString()}.</span>
      </td></tr>`
    )
    .join('');
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f7f7f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;">
    <tr><td style="padding:20px 16px 8px;">
      <h1 style="margin:0;font-size:18px;color:#1a1a1a;">${one ? `A ${one} voltou a abrir para o robô` : 'Fontes voltaram a abrir para o robô'}</h1>
      <p style="margin:8px 0 0;color:#555;font-size:14px;">O teste semanal pediu uma página e ela respondeu com a taxa, sem bloqueio.</p>
    </td></tr>
    ${items}
    <tr><td style="padding:16px;color:#777;font-size:13px;line-height:19px;">
      O robô continua fora da lista diária. Ele só volta com o seu sim.
    </td></tr>
  </table>
</body></html>`;
  return { subject, html, text };
}

async function sendEmail(to: string[], mail: { subject: string; html: string; text: string }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: EMAIL_FROM, to, ...mail }),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

function age(hours: number | null): string {
  if (hours === null) return 'no active offers';
  if (hours < 72) return `${hours} hours`;
  return `${Math.floor(hours / 24)} days`;
}

function renderEmail(stale: Stale[]): { subject: string; html: string; text: string } {
  const names = stale.map((s) => s.label).join(', ');
  const subject = `SnapGain: ${names} not updated for ${STALE_HOURS}+ hours`;
  const lines = stale.map(
    (s) => `- ${s.label}: last update ${s.last ? new Date(s.last).toUTCString() : 'never'} (${age(s.hours)}), ${s.offers} active offers. Updated by the ${s.run}.`
  );
  const text = `These sources have not been updated for ${STALE_HOURS} hours or more:\n\n${lines.join('\n')}\n\nThe site still shows their last rates. Check the run in GitHub Actions (Denysmelo2/snapgain-scraper) and the freshness table on ${APP_URL}/admin.\n\nYou get this email once a day while a source is stale.`;
  const rows = stale
    .map(
      (s) => `<tr><td style="padding:10px 16px;border-bottom:1px solid #eee;font-size:14px;color:#333;line-height:20px;">
        <strong>${s.label}</strong>: ${age(s.hours)} without an update, ${s.offers} active offers<br>
        <span style="color:#777;">Last update ${s.last ? new Date(s.last).toUTCString() : 'never'}. Updated by the ${s.run}.</span>
      </td></tr>`
    )
    .join('');
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f7f7f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;">
    <tr><td style="padding:20px 16px 8px;">
      <h1 style="margin:0;font-size:18px;color:#1a1a1a;">${stale.length === 1 ? 'A source is' : `${stale.length} sources are`} not updating</h1>
      <p style="margin:8px 0 0;color:#555;font-size:14px;">No update for ${STALE_HOURS} hours or more. The site still shows their last rates.</p>
    </td></tr>
    ${rows}
    <tr><td style="padding:16px;color:#777;font-size:13px;line-height:19px;">
      Check the run in GitHub Actions (Denysmelo2/snapgain-scraper) and the freshness table on <a href="${APP_URL}/admin" style="color:#7c3aed;">/admin</a>.
      You get this email once a day while a source is stale.
    </td></tr>
  </table>
</body></html>`;
  return { subject, html, text };
}

Deno.serve(async (req) => {
  if (!isAuthorized(req)) return new Response('Unauthorized', { status: 401 });
  const dryRun = new URL(req.url).searchParams.get('dry_run') === '1';

  const { data, error } = await supabase.rpc('source_freshness');
  if (error) {
    console.error('[source-alert] source_freshness failed', error.message);
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }
  const stale = findStale((data ?? []) as FreshnessRow[]);
  const recipients = ALERT_EMAIL.split(',').map((s) => s.trim()).filter(Boolean);

  // The weekly block tests. A missing table (0063 not applied) or a read
  // error must not stop the stale alert, so it is only logged.
  let toNotify: ProbeRow[] = [];
  const { data: probes, error: probeErr } = await supabase
    .from('source_probes')
    .select('source, status, http_status, detail, checked_at, notified_at');
  if (probeErr) console.error('[source-alert] source_probes read failed', probeErr.message);
  else toNotify = probesToNotify((probes ?? []) as ProbeRow[]);

  const summary: Record<string, unknown> = {
    dry_run: dryRun,
    stale,
    probes_open: toNotify.map((r) => r.source),
    recipients: recipients.length,
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  if ((!stale.length && !toNotify.length) || dryRun) {
    return json({ ok: true, sent: false, ...summary });
  }
  if (!RESEND_API_KEY || !recipients.length) {
    console.error('[source-alert] RESEND_API_KEY or ALERT_EMAIL not set; stale:', stale.map((s) => s.label), 'open:', summary.probes_open);
    return json({ error: 'RESEND_API_KEY or ALERT_EMAIL not set', ...summary }, 500);
  }

  const sent: Record<string, unknown> = {};
  let failed = false;

  if (stale.length) {
    const r = await sendEmail(recipients, renderEmail(stale));
    if (!r.ok) {
      console.error('[source-alert] Resend (stale)', r.status, r.body);
      failed = true;
    } else sent.stale_resend_id = r.body.id;
  }

  if (toNotify.length) {
    const r = await sendEmail(recipients, renderProbeEmail(toNotify));
    if (!r.ok) {
      console.error('[source-alert] Resend (probe)', r.status, r.body);
      failed = true;
    } else {
      sent.probe_resend_id = r.body.id;
      const { error: stampErr } = await supabase
        .from('source_probes')
        .update({ notified_at: new Date().toISOString() })
        .in('source', toNotify.map((p) => p.source));
      if (stampErr) console.error('[source-alert] could not stamp notified_at', stampErr.message);
    }
  }

  if (failed) return json({ error: 'Resend failed', ...sent, ...summary }, 502);
  return json({ ok: true, sent: true, ...sent, ...summary });
});
