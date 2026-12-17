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
// Since 17/12 (handover docs/HANDOVER_CLAUDE_CODE_2026-12-17-email-todos-
// rota-sem-login-onboarding.md, part A; src 0061) every account with a
// confirmed email gets it every day, in one of three versions (log column
// `version`):
//   * 'favourites': a subscriber's favourites and student sections;
//   * 'top': a subscriber with nothing to say about their favourites gets
//     today's top boosts on the whole site (last 24 hours, max 10 stores);
//   * 'free': not a subscriber, trial or admin. It names the favourites
//     that got a boost (or else today's top boosts) and nothing more: no
//     rate, no platform, no store page, because the site shows them none.
//
// Rules:
//   * only users with a switch on (rpc list_daily_email_recipients): on by
//     default since 0061 (owner's decision), off in one click;
//   * the email shows nothing the site hides from non-subscribers (above);
//     with only the student section on, a non-subscriber is skipped
//     (status 'skipped_not_premium');
//   * no empty email (status 'skipped_empty'): only when the whole site
//     has no boost in the last 24 hours, or the favourites switch is off
//     and there is no student news;
//   * the summary warns when there are more than 80 candidates: Resend's
//     free plan sends 100 emails a day;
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
  type FavouriteItem,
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
const TOP_MAX = 10; // stores in "Today's top boosts"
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
      .select('store_id, platform, rate, rate_breakdown')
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

async function links(userId: string) {
  const page = (q: string) => `${APP_URL}/email/unsubscribe?${q}`;
  const [fav, stu, all] = await Promise.all([
    unsubscribeQuery(UNSUB_SECRET, userId, 'favourites'),
    unsubscribeQuery(UNSUB_SECRET, userId, 'student'),
    unsubscribeQuery(UNSUB_SECRET, userId, 'all'),
  ]);
  return {
    favourites: page(fav),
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

  const summary = {
    candidates: recipients.length,
    sent: 0,
    by_version: { favourites: 0, top: 0, free: 0 },
    skipped_empty: 0,
    skipped_not_premium: 0,
    skipped_recent: 0,
    failed: 0,
    dry_run: dryRun,
    ...(recipients.length > VOLUME_WARNING
      ? { warning: `${recipients.length} candidates: Resend's free plan sends 100 emails a day. Time to change plan.` }
      : {}),
  };
  const previews: Array<{ user_id: string; version: string; subject: string; favourites: number; student: number; top: number; free: number }> = [];
  let top: FavouriteItem[] | null = null; // read once, when first needed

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
    if (r.favourites_on && top === null) top = await topBoostsToday();
    const plan = planEmail(r, favourites, news, r.favourites_on ? top || [] : []);
    if (plan.skip) {
      await log(r.user_id, plan.skip, 0, since);
      summary[plan.skip] += 1;
      continue;
    }
    const version = plan.version!;
    const l = await links(r.user_id);
    const email = renderDailyEmail({ userName: r.name, ...plan, appUrl: APP_URL, links: l });
    const count = plan.favourites.length + plan.studentFavourites.length + plan.studentNews.length + plan.top.length + plan.free.length;
    if (dryRun) {
      await log(r.user_id, 'dry_run', count, since, { version });
      previews.push({
        user_id: r.user_id,
        version,
        subject: email.subject,
        favourites: plan.favourites.length,
        student: plan.studentFavourites.length + plan.studentNews.length,
        top: plan.top.length,
        free: plan.free.length,
      });
      summary.sent += 1;
      summary.by_version[version] += 1;
      continue;
    }
    try {
      const { id } = await sendViaResend({ to: r.email, ...email, oneClick: l.oneClick });
      await log(r.user_id, 'sent', count, since, { provider_message_id: id, version });
      const now = new Date().toISOString();
      await supabase
        .from('user_notification_prefs')
        .update({ daily_email_last_sent_at: now, boost_email_last_sent_at: now })
        .eq('user_id', r.user_id);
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
