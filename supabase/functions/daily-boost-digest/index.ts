// daily-boost-digest — the daily email (since 11/12/2026; handover
// docs/HANDOVER_CLAUDE_CODE_2026-12-11c-email-diario.md).
//
// Same function and same pg_cron job (`daily-boost-digest`, 11:00) as the
// old boost digest, so nothing changes in the schedule. One email a day per
// user, two sections, each with its own switch (src 0057):
//   * favourites_email_enabled: every favourite store, boosts of the last
//     24 hours first, then today's best cashback and gift-card rate of each
//     (no stacks; a button opens the store page);
//   * student_email_enabled (is_student only): each favourite's student
//     offer, then up to 10 student offers new or higher since the last
//     email; no link, no code, no maths.
// Pure parts in ./digest.ts (tested in tests/dailyEmail.test.js).
//
// Since 17/12 (handover docs/HANDOVER_CLAUDE_CODE_2026-12-17b-email-
// conteudo-geral.md; src 0066) everyone with the email on gets one every
// day, in one of three versions (log column `version`, see ./digest.ts):
//   * 'general': their favourites on top, then Boosted today, Paying the
//     most today, Strategy to try, Getting started tip and Student
//     discounts;
//   * 'favourites': they chose "Only my favourite stores" (scope
//     'favourites') and have a favourite to show;
//   * 'free': not a subscriber, trial or admin: the general email with
//     store names and rates only (no platform, no route, no gift card).
// Before 0066 the log also has 'top' (a subscriber with no news on their
// favourites got the top boosts only).
//
// Rules:
//   * everyone with a confirmed email, unless they said no (rpc
//     list_daily_email_recipients, 0066: the master switch
//     daily_email_enabled; an account with no preference row counts as
//     on); off in one click;
//   * the email shows nothing the site hides from non-subscribers (above);
//   * no empty email (status 'skipped_empty'): the strategy and the tip
//     are there every day, so only when those tables are empty and there
//     is nothing else;
//   * the summary warns when there are more than 80 candidates, counting
//     the rate-alert emails sent today (src 0068): Resend's free plan
//     sends 100 emails a day;
//   * at most one email in 20 hours;
//   * every email can be switched off without signing in: signed links to
//     the site's /email/unsubscribe page, and the List-Unsubscribe header
//     with RFC 8058 one-click POST to the email-unsubscribe function.
//   * offers follow the site's freshness rule (verified in the last 30
//     days); retired platforms stay out.
//
// Auth model: verify_jwt=false because pg_cron / pg_net don't carry a
// JWT. We require X-Internal-Key OR the service-role-key in
// Authorization. Anonymous traffic is rejected.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   (set by Supabase)
//   RESEND_API_KEY, EMAIL_FROM
//   EMAIL_UNSUBSCRIBE_SECRET                  (new, 0057: signs the
//                                              switch-off links; also set
//                                              on email-unsubscribe)
//   INTERNAL_SYNC_KEY                         optional, for manual calls
//
// Query params:
//   dry_run=1   — builds every email and logs it (status 'dry_run', kind
//                 'daily') but sends nothing; returns the subjects.
//   user_id=<u> — only that user (debugging).

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  RETIRED_PLATFORMS,
  bestCashback,
  bestGiftCard,
  boostLine,
  studentForEmail,
  studentNews,
  topBoosts,
  planEmail,
  renderDailyEmail,
  payingMost,
  strategyOfDay,
  tipOfDay,
  type FavouriteItem,
  type Extras,
  type Tip,
} from './digest.ts';
import { unsubscribeQuery } from '../_shared/emailToken.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') || 'SnapGain <noreply@snapgain.uk>';
const INTERNAL_SYNC_KEY = Deno.env.get('INTERNAL_SYNC_KEY');
const UNSUB_SECRET = Deno.env.get('EMAIL_UNSUBSCRIBE_SECRET') || '';
const APP_URL = Deno.env.get('APP_URL') || 'https://snapgain.uk';
const STALE_DAYS = 30; // src/lib/dataFreshness.js
const DAY = 24 * 60 * 60 * 1000;
const TOP_MAX = 10; // stores in "Boosted today"
const PAYING_MAX = 5; // stores in "Paying the most today"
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

type Recipient = {
  user_id: string;
  email: string;
  name: string | null;
  last_sent: string | null;
  favourites_on: boolean;
  student_on: boolean;
  is_student: boolean;
  can_see_pro: boolean;
  scope: string | null; // 'all' | 'favourites' (0066)
  has_prefs: boolean; // false: no preference row yet (0066)
  signed_up_at: string | null; // for the tip of the day
};

const notRetired = `(${RETIRED_PLATFORMS.join(',')})`;

async function favouritesOf(userId: string, since: string, withStudent: boolean): Promise<FavouriteItem[]> {
  const { data: favs } = await supabase.from('user_favourites').select('store_id').eq('user_id', userId);
  const ids = [...new Set((favs || []).map((f: any) => f.store_id))];
  if (!ids.length) return [];
  const fresh = new Date(Date.now() - STALE_DAYS * DAY).toISOString();
  const [stores, cashback, gift, boosts, student] = await Promise.all([
    supabase.from('stores').select('id, name, slug, in_nx_network').in('id', ids),
    supabase
      .from('cashback_offers')
      .select('store_id, platform, rate, rate_breakdown, conditions')
      .in('store_id', ids)
      .eq('is_active', true)
      .gte('last_verified_at', fresh)
      .not('platform', 'in', notRetired),
    supabase
      .from('gift_card_offers')
      .select('store_id, platform, discount_pct')
      .in('store_id', ids)
      .eq('is_active', true)
      .gte('last_verified_at', fresh)
      .not('platform', 'in', notRetired),
    supabase
      .from('booster_events')
      .select('store_id, platform, offer_table, event, old_rate, new_rate, detected_at')
      .in('store_id', ids)
      .in('event', ['entered_boost', 'rate_up'])
      .not('platform', 'in', notRetired)
      .gte('detected_at', since)
      .order('detected_at', { ascending: false })
      .limit(100),
    withStudent
      ? supabase
          .from('student_offers')
          .select('store_id, platform, discount_pct, discount_gbp, is_general, title, channel, ends_at')
          .in('store_id', ids)
          .eq('is_active', true)
          .gte('last_verified_at', fresh)
      : Promise.resolve({ data: [] as any[] }),
  ]);
  const by = (rows: any[] | null | undefined) => {
    const m = new Map<string, any[]>();
    for (const r of rows || []) {
      if (!m.has(r.store_id)) m.set(r.store_id, []);
      m.get(r.store_id)!.push(r);
    }
    return m;
  };
  const cb = by(cashback.data), gc = by(gift.data), bo = by(boosts.data), st = by(student.data);
  return (stores.data || []).map((s: any) => ({
    storeId: s.id,
    storeName: s.name,
    storeSlug: s.slug || null,
    boosts: (bo.get(s.id) || []).map(boostLine),
    cashback: bestCashback(cb.get(s.id) || [], s.in_nx_network === true),
    giftCard: bestGiftCard(gc.get(s.id) || []),
    student: studentForEmail(st.get(s.id) || []),
  }));
}

async function studentNewsSince(since: string, skipStoreIds: Set<string>) {
  const { data } = await supabase
    .from('student_offers')
    .select('store_id, platform, discount_pct, discount_gbp, is_general, title, channel, ends_at, first_seen_at, previous_discount_pct, discount_changed_at')
    .eq('is_active', true)
    .or(`first_seen_at.gt.${since},discount_changed_at.gt.${since}`)
    .order('discount_pct', { ascending: false, nullsFirst: false })
    .limit(300);
  const rows = data || [];
  const ids = [...new Set(rows.map((r: any) => r.store_id))];
  const names = new Map<string, any>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data: s } = await supabase
      .from('stores')
      .select('id, name, slug, is_active')
      .in('id', ids.slice(i, i + 100));
    for (const x of s || []) names.set(x.id, x);
  }
  return studentNews(
    rows
      .filter((r: any) => names.get(r.store_id)?.is_active !== false)
      .map((r: any) => ({ ...r, store_name: names.get(r.store_id)?.name, store_slug: names.get(r.store_id)?.slug })),
    since,
    skipStoreIds
  );
}

/** Today's top boosts on the whole site (last 24 hours), active stores
 *  only. Read once per run. */
async function topBoostsToday(): Promise<FavouriteItem[]> {
  const since = new Date(Date.now() - DAY).toISOString();
  const { data, error } = await supabase
    .from('booster_events')
    .select('store_id, platform, offer_table, event, old_rate, new_rate, detected_at')
    .in('event', ['entered_boost', 'rate_up'])
    .not('platform', 'in', notRetired)
    .gte('detected_at', since)
    .order('detected_at', { ascending: false })
    .limit(500);
  if (error) console.error('top boosts:', error.message);
  const rows = data || [];
  const ids = [...new Set(rows.map((r: any) => r.store_id).filter(Boolean))];
  const stores = new Map<string, any>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data: s } = await supabase.from('stores').select('id, name, slug, is_active').in('id', ids.slice(i, i + 100));
    for (const x of s || []) stores.set(x.id, x);
  }
  return topBoosts(
    rows
      .filter((r: any) => stores.has(r.store_id) && stores.get(r.store_id).is_active !== false)
      .map((r: any) => ({ ...r, store_name: stores.get(r.store_id).name, store_slug: stores.get(r.store_id).slug })),
    TOP_MAX
  );
}

/** Every value of `col` a query returns, reading page after page
 *  (PostgREST hands back at most 1,000 rows at a time). */
async function everyStoreId(label: string, query: () => any, col = 'store_id'): Promise<string[]> {
  const out: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query().range(from, from + 999);
    if (error) {
      console.error(`${label}:`, error.message);
      break;
    }
    for (const r of data || []) if (r[col]) out.push(r[col]);
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** The everyday stores "Paying the most today" may show: a gift card on
 *  sale (active, read in the last 30 days, platform not retired), featured
 *  on the site, or someone's favourite. Read once per run. */
async function everydayStoreIds(): Promise<Set<string>> {
  const fresh = new Date(Date.now() - STALE_DAYS * DAY).toISOString();
  const lists = await Promise.all([
    everyStoreId('gift card stores', () =>
      supabase
        .from('gift_card_offers')
        .select('store_id')
        .eq('is_active', true)
        .gte('last_verified_at', fresh)
        .not('platform', 'in', notRetired)
        .order('id', { ascending: true })
    ),
    everyStoreId('featured stores', () => supabase.from('stores').select('id').eq('is_featured', true).order('id', { ascending: true }), 'id'),
    everyStoreId('favourite stores', () =>
      supabase.from('user_favourites').select('store_id').order('user_id', { ascending: true }).order('store_id', { ascending: true })
    ),
  ]);
  return new Set(lists.flat());
}

/** Paying the most today: the active everyday stores with the highest
 *  fresh cashback rate, leaving out those already in "Boosted today".
 *  Reads the 300 highest rates; when fewer than PAYING_MAX stores are left
 *  after the filter, the 1,000 highest. */
async function payingToday(skipStoreIds: Set<string>): Promise<FavouriteItem[]> {
  const fresh = new Date(Date.now() - STALE_DAYS * DAY).toISOString();
  const everyday = await everydayStoreIds();
  const stores = new Map<string, any>();
  let list: FavouriteItem[] = [];
  for (const limit of [300, 1000]) {
    const { data, error } = await supabase
      .from('cashback_offers')
      .select('store_id, platform, rate, rate_breakdown, conditions')
      .eq('is_active', true)
      .gte('last_verified_at', fresh)
      .not('platform', 'in', notRetired)
      .order('rate', { ascending: false })
      .limit(limit);
    if (error) console.error('paying most:', error.message);
    const rows = (data || []).filter((r: any) => everyday.has(r.store_id));
    const ids = [...new Set(rows.map((r: any) => r.store_id))].filter((id) => !stores.has(id));
    for (let i = 0; i < ids.length; i += 100) {
      const { data: s } = await supabase.from('stores').select('id, name, slug, is_active').in('id', ids.slice(i, i + 100));
      for (const x of s || []) stores.set(x.id, x);
    }
    list = payingMost(
      rows
        .filter((r: any) => stores.has(r.store_id) && stores.get(r.store_id).is_active !== false)
        .map((r: any) => ({ ...r, store_name: stores.get(r.store_id).name, store_slug: stores.get(r.store_id).slug })),
      skipStoreIds,
      PAYING_MAX,
      everyday
    );
    if (list.length >= PAYING_MAX || (data || []).length < limit) break;
  }
  return list;
}

/** Today's strategy (the playbook's order, one a day) and every tip. */
async function strategyAndTips() {
  const [strategies, tips] = await Promise.all([
    supabase
      .from('curated_strategies')
      .select('slug, title, description, hero_return_label, display_order')
      .eq('is_active', true)
      .order('display_order', { ascending: true })
      .order('slug', { ascending: true }),
    supabase.from('email_tips').select('day, title, body, link').order('day', { ascending: true }),
  ]);
  if (strategies.error) console.error('strategies:', strategies.error.message);
  if (tips.error) console.error('email_tips:', tips.error.message);
  return { strategy: strategyOfDay(strategies.data || []), tips: (tips.data || []) as Tip[] };
}

async function links(userId: string) {
  const page = (q: string) => `${APP_URL}/email/unsubscribe?${q}`;
  const [stu, all] = await Promise.all([
    unsubscribeQuery(UNSUB_SECRET, userId, 'student'),
    unsubscribeQuery(UNSUB_SECRET, userId, 'all'),
  ]);
  return {
    student: page(stu),
    all: page(all),
    settings: `${APP_URL}/settings#daily-email`,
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
        // RFC 2369 + RFC 8058: one click switches every email off, no sign-in.
        'List-Unsubscribe': `<${p.oneClick}>, <mailto:support@snapgain.uk?subject=unsubscribe%20daily%20emails>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
  return await res.json();
}

async function log(userId: string, status: string, count: number, since: string, extra: Record<string, unknown> = {}) {
  const { error } = await supabase.from('boost_digest_log').insert({
    user_id: userId,
    sent_at: new Date().toISOString(),
    event_count: count,
    since,
    status,
    kind: 'daily',
    ...extra,
  });
  // Before 0061 the skip statuses were refused here without a word.
  if (error) console.error(`boost_digest_log (${status}):`, error.message);
}

Deno.serve(async (req) => {
  if (!isAuthorized(req)) return new Response('Unauthorized', { status: 401 });
  const url = new URL(req.url);
  const dryRun = url.searchParams.get('dry_run') === '1';
  const onlyUser = url.searchParams.get('user_id');

  if (!UNSUB_SECRET) {
    // Every email needs its switch-off links; without the secret there are none.
    return new Response(JSON.stringify({ ok: false, error: 'EMAIL_UNSUBSCRIBE_SECRET is not set: nothing sent.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { data, error } = await supabase.rpc('list_daily_email_recipients');
  if (error) return new Response(JSON.stringify({ ok: false, error: error.message }), { status: 500 });
  let recipients = (data || []) as Recipient[];
  if (onlyUser) recipients = recipients.filter((r) => r.user_id === onlyUser);

  // Rate-alert emails already sent today (07:30, src 0068) count towards
  // Resend's 100 a day too.
  const { count: alertsToday } = await supabase
    .from('boost_digest_log')
    .select('id', { count: 'exact', head: true })
    .eq('kind', 'rate_alert')
    .eq('status', 'sent')
    .gte('sent_at', new Date(Date.now() - 20 * 60 * 60 * 1000).toISOString());
  const dayTotal = recipients.length + (alertsToday || 0);

  const summary = {
    candidates: recipients.length,
    rate_alert_emails_today: alertsToday || 0,
    sent: 0,
    by_version: { favourites: 0, general: 0, free: 0 },
    skipped_empty: 0,
    skipped_not_premium: 0,
    skipped_recent: 0,
    failed: 0,
    dry_run: dryRun,
    ...(dayTotal > VOLUME_WARNING
      ? { warning: `${recipients.length} candidates + ${alertsToday || 0} rate-alert emails today = ${dayTotal}: Resend's free plan sends 100 emails a day. Time to change plan.` }
      : {}),
  };
  const previews: Array<{ user_id: string; version: string; subject: string; favourites: number; student: number; top: number; paying: number; strategy: string | null; tip: number | null }> = [];
  // The same for everyone today: read once, when first needed.
  let today: { top: FavouriteItem[]; paying: FavouriteItem[]; strategy: Extras['strategy']; tips: Tip[] } | null = null;

  for (const r of recipients) {
    // At most one email in 20 hours.
    if (r.last_sent && Date.now() - Date.parse(r.last_sent) < 20 * 60 * 60 * 1000 && !onlyUser) {
      summary.skipped_recent += 1;
      continue;
    }
    const since = r.last_sent && Date.now() - Date.parse(r.last_sent) < 7 * DAY ? new Date(r.last_sent).toISOString() : new Date(Date.now() - DAY).toISOString();
    // Student offers are Pro content: only subscribers get that section.
    const studentOn = r.can_see_pro && r.student_on && r.is_student;
    const favourites = r.favourites_on || studentOn ? await favouritesOf(r.user_id, since, studentOn) : [];
    // A favourite's student offer is listed once, in the favourites'
    // block: news leaves those stores out.
    const favIds = new Set(favourites.filter((f) => f.student).map((f) => f.storeId!).filter(Boolean));
    const news = studentOn ? await studentNewsSince(since, favIds) : [];
    if (today === null) {
      const top = await topBoostsToday();
      const [paying, st] = await Promise.all([payingToday(new Set(top.map((t) => t.storeId!).filter(Boolean))), strategyAndTips()]);
      today = { top, paying, ...st };
    }
    const plan = planEmail(r, favourites, news, {
      top: today.top,
      paying: today.paying,
      strategy: today.strategy,
      tip: tipOfDay(today.tips, r.signed_up_at),
    });
    if (plan.skip) {
      await log(r.user_id, plan.skip, 0, since);
      summary[plan.skip] += 1;
      continue;
    }
    const version = plan.version!;
    const l = await links(r.user_id);
    const email = renderDailyEmail({ userName: r.name, ...plan, appUrl: APP_URL, links: l });
    const count = plan.favourites.length + plan.studentFavourites.length + plan.studentNews.length + plan.top.length + plan.paying.length;
    if (dryRun) {
      await log(r.user_id, 'dry_run', count, since, { version });
      previews.push({
        user_id: r.user_id,
        version,
        subject: email.subject,
        favourites: plan.favourites.length,
        student: plan.studentFavourites.length + plan.studentNews.length,
        top: plan.top.length,
        paying: plan.paying.length,
        strategy: plan.strategy?.slug ?? null,
        tip: plan.tip?.day ?? null,
      });
      summary.sent += 1;
      summary.by_version[version] += 1;
      continue;
    }
    try {
      const { id } = await sendViaResend({ to: r.email, ...email, oneClick: l.oneClick });
      await log(r.user_id, 'sent', count, since, { provider_message_id: id, version });
      const now = new Date().toISOString();
      // An account with no preference row gets one now, with what the list
      // assumed for it (0066: every section on, student as on the profile).
      const { error: upErr } = await supabase.from('user_notification_prefs').upsert(
        {
          user_id: r.user_id,
          daily_email_last_sent_at: now,
          boost_email_last_sent_at: now,
          ...(r.has_prefs ? {} : { daily_email_enabled: true, favourites_email_enabled: r.favourites_on, student_email_enabled: r.student_on }),
        },
        { onConflict: 'user_id' }
      );
      if (upErr) console.error('last sent:', upErr.message);
      summary.sent += 1;
      summary.by_version[version] += 1;
    } catch (err) {
      await log(r.user_id, 'failed', count, since, { version, error: err instanceof Error ? err.message : String(err) });
      summary.failed += 1;
    }
  }

  return new Response(JSON.stringify({ ok: true, summary, ...(dryRun ? { previews } : {}) }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
