// push-notify — boosts on your favourites, on your phone (handover
// docs/HANDOVER_CLAUDE_CODE_2026-12-18e-app-instalavel-e-push.md; src 0070).
//
// Two ways in:
//   * pg_cron 'push-notify-daily' at 08:05 London (after the 03:00 and
//     04:30 robot runs, which write most boosts). For everyone with a
//     device (rpc list_push_users) and "Boosts on my favourites" on: the
//     entered_boost / rate_up events on their favourite stores since their
//     last boost notice (at most 48 hours back), one notice a day at most,
//     subscriber or free version (./notify.ts).
//   * "Send a test" on the site: body {"test": true} with the person's own
//     JWT. Sends ./notify.ts testNotice() to their own devices only; at
//     most 5 tests in 10 minutes.
//
// Devices: a 404/410 from the push service removes the device; any other
// error counts, and the 5th in a row removes it (../_shared/webpush.ts).
// Log: boost_digest_log, kind 'push_boost' or 'push_test', status 'sent',
// 'failed' or 'dry_run', version 'pro' | 'free'; `since` is where the
// run started for that person, so the next run carries on from there.
//
// Auth model: verify_jwt=false (pg_cron / pg_net carry no JWT). The daily
// run needs X-Internal-Key OR the service-role key in Authorization, as
// daily-boost-digest. The test needs a signed-in person's JWT
// (auth.getUser); the service-role key is not a person.
//
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (set by Supabase),
// INTERNAL_SYNC_KEY optional. The VAPID keys come from the Vault (rpc
// get_vapid_keys), never from an env var or a log.
//
// Query params (daily run):
//   dry_run=1   — builds every notice and logs it (status 'dry_run') but
//                 sends nothing; returns the notices.
//   user_id=<u> — only that user (debugging).

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { bestBoosts, boostNotice, canSendToday, sinceFor, testNotice, RETIRED, type BoostEvent, type Store } from './notify.ts';
import { devicesOf, loadVapid, sendToDevices } from '../_shared/webpush.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const INTERNAL_SYNC_KEY = Deno.env.get('INTERNAL_SYNC_KEY');

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function isService(req: Request): boolean {
  const internal = req.headers.get('x-internal-key');
  if (INTERNAL_SYNC_KEY && internal === INTERNAL_SYNC_KEY) return true;
  return (req.headers.get('authorization') || '') === `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`;
}

async function log(userId: string, kind: string, status: string, count: number, since: string, extra: Record<string, unknown> = {}) {
  const { error } = await supabase.from('boost_digest_log').insert({
    user_id: userId,
    sent_at: new Date().toISOString(),
    event_count: count,
    since,
    status,
    kind,
    ...extra,
  });
  if (error) console.error(`boost_digest_log (${kind} ${status}):`, error.message);
}

/** "Send a test": the signed-in person's own devices. */
async function sendTest(req: Request) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || token === SUPABASE_SERVICE_ROLE_KEY) return json(401, { ok: false, error: 'Sign in to send a test.' });
  const { data: u, error: uErr } = await supabase.auth.getUser(token);
  if (uErr || !u?.user) return json(401, { ok: false, error: 'Sign in to send a test.' });
  const userId = u.user.id;

  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { count } = await supabase
    .from('boost_digest_log')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('kind', 'push_test')
    .gte('sent_at', tenMinAgo);
  if ((count || 0) >= 5) return json(429, { ok: false, error: 'That is a lot of tests. Try again in a few minutes.' });

  const vapid = await loadVapid(supabase);
  if (!vapid) return json(503, { ok: false, error: 'Phone alerts are not set up yet.' });
  const devices = (await devicesOf(supabase, [userId])).get(userId) || [];
  if (!devices.length) return json(404, { ok: false, error: 'No device has alerts on yet.' });

  const r = await sendToDevices(supabase, vapid, devices, testNotice());
  await log(userId, 'push_test', r.sent ? 'sent' : 'failed', r.sent, new Date().toISOString(), {
    ...(r.errors.length ? { error: r.errors.join(' | ').slice(0, 500) } : {}),
  });
  return json(200, { ok: r.sent > 0, sent: r.sent, failed: r.failed, removed: r.removed });
}

/** Every store id in `ids`, with its name and slug. */
async function storesById(ids: string[]): Promise<Map<string, Store>> {
  const out = new Map<string, Store>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('stores').select('id, name, slug').in('id', ids.slice(i, i + 100));
    if (error) throw new Error(`stores: ${error.message}`);
    for (const s of (data || []) as Store[]) out.set(s.id, s);
  }
  return out;
}

async function dailyRun(url: URL) {
  const dryRun = url.searchParams.get('dry_run') === '1';
  const onlyUser = url.searchParams.get('user_id');

  const { data: users, error } = await supabase.rpc('list_push_users');
  if (error) return json(500, { ok: false, error: error.message });
  let people = ((users || []) as Array<{ user_id: string; can_see_pro: boolean; boost_on: boolean }>).filter((p) => p.boost_on);
  if (onlyUser) people = people.filter((p) => p.user_id === onlyUser);

  const summary: Record<string, unknown> = { people: people.length, notices: 0, sent: 0, failed: 0, removed: 0, skipped_today: 0, no_boosts: 0, dry_run: dryRun };
  if (!people.length) return json(200, { ok: true, summary });

  const vapid = dryRun ? null : await loadVapid(supabase);
  if (!dryRun && !vapid) return json(503, { ok: false, error: 'VAPID keys are not in the Vault (vapid_public_key, vapid_private_key): nothing sent.' });

  const ids = people.map((p) => p.user_id);
  // Each person's last boost notice.
  const lastSent = new Map<string, string>();
  {
    const { data: logs, error: lErr } = await supabase
      .from('boost_digest_log')
      .select('user_id, sent_at')
      .eq('kind', 'push_boost')
      .eq('status', 'sent')
      .in('user_id', ids)
      .gte('sent_at', new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString())
      .order('sent_at', { ascending: false });
    if (lErr) return json(500, { ok: false, error: lErr.message });
    for (const l of logs || []) if (!lastSent.has(l.user_id)) lastSent.set(l.user_id, l.sent_at);
  }
  // Favourites.
  const favs = new Map<string, Set<string>>();
  {
    const { data, error: fErr } = await supabase.from('user_favourites').select('user_id, store_id').in('user_id', ids);
    if (fErr) return json(500, { ok: false, error: fErr.message });
    for (const f of data || []) {
      if (!favs.has(f.user_id)) favs.set(f.user_id, new Set());
      favs.get(f.user_id)!.add(f.store_id);
    }
  }
  const allStoreIds = [...new Set([...favs.values()].flatMap((s) => [...s]))];
  // Boost events on those stores in the last 48 hours (each person's own
  // window is applied in bestBoosts).
  const events: BoostEvent[] = [];
  const from = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  for (let i = 0; i < allStoreIds.length; i += 100) {
    const { data, error: eErr } = await supabase
      .from('booster_events')
      .select('store_id, platform, offer_table, event, old_rate, new_rate, detected_at')
      .in('store_id', allStoreIds.slice(i, i + 100))
      .in('event', ['entered_boost', 'rate_up'])
      .not('platform', 'in', `(${RETIRED.map((p) => `"${p}"`).join(',')})`)
      .gte('detected_at', from)
      .order('detected_at', { ascending: false })
      .limit(1000);
    if (eErr) return json(500, { ok: false, error: eErr.message });
    events.push(...((data || []) as BoostEvent[]));
  }
  const stores = await storesById(allStoreIds);
  const devices = dryRun ? new Map() : await devicesOf(supabase, ids);
  const previews: Array<{ user_id: string; version: string; title: string; body: string; url: string; boosts: number }> = [];

  for (const p of people) {
    const last = lastSent.get(p.user_id);
    if (!canSendToday(last)) {
      summary.skipped_today = (summary.skipped_today as number) + 1;
      continue;
    }
    const since = sinceFor(last);
    const boosts = bestBoosts(events, stores, favs.get(p.user_id) || new Set(), since);
    const version = p.can_see_pro ? 'pro' : 'free';
    const notice = boostNotice(boosts, version);
    if (!notice) {
      summary.no_boosts = (summary.no_boosts as number) + 1;
      continue;
    }
    summary.notices = (summary.notices as number) + 1;
    if (dryRun) {
      await log(p.user_id, 'push_boost', 'dry_run', boosts.length, since, { version });
      previews.push({ user_id: p.user_id, version, title: notice.title, body: notice.body, url: notice.url, boosts: boosts.length });
      continue;
    }
    const r = await sendToDevices(supabase, vapid!, devices.get(p.user_id) || [], notice);
    summary.sent = (summary.sent as number) + r.sent;
    summary.failed = (summary.failed as number) + r.failed;
    summary.removed = (summary.removed as number) + r.removed;
    await log(p.user_id, 'push_boost', r.sent ? 'sent' : 'failed', boosts.length, since, {
      version,
      ...(r.errors.length ? { error: r.errors.join(' | ').slice(0, 500) } : {}),
    });
  }

  return json(200, { ok: true, summary, ...(dryRun ? { previews } : {}) });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { ok: false, error: 'POST only' });
  const url = new URL(req.url);
  let body: { test?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  if (body?.test === true || url.searchParams.get('test') === '1') {
    try {
      return await sendTest(req);
    } catch (e) {
      console.error('push test:', e instanceof Error ? e.message : String(e));
      return json(500, { ok: false, error: 'Could not send the test.' });
    }
  }
  if (!isService(req)) return new Response('Unauthorized', { status: 401, headers: cors });
  try {
    return await dailyRun(url);
  } catch (e) {
    return json(500, { ok: false, error: e instanceof Error ? e.message : String(e) });
  }
});
