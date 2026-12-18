-- 0068_rate_alerts.sql — "Alert me when Boots pays 8% or more"
-- (handover docs/HANDOVER_CLAUDE_CODE_2026-12-18d-alerta-de-taxa.md).
--
-- 1. user_rate_alerts: one alert per user, store and kind
--    ('pct': the store's best % today, cashback or gift-card discount,
--    whichever is higher; 'avios': Avios per £1 on the Avios eStore).
--    Each person reads, adds, changes and removes only their own; anon
--    sees nothing. People may change only threshold and is_active; the
--    firing state (is_above, last_triggered_*) is written by the
--    rate-alerts function (service role).
-- 2. At most 1 alert for an account that does not subscribe, 20 for a
--    subscriber, trial or admin (the rule of can_read_pro(), 0053), in a
--    before-insert trigger with a clear message. The hint says which
--    limit was hit ('rate_alert_limit_free' / 'rate_alert_limit_pro'), so
--    the site can offer the free trial.
-- 3. user_notification_prefs.rate_alert_email_enabled: "Turn off all
--    emails" turns it off too (email-unsubscribe, prefsOff('all')); adding
--    an alert, turning one back on or changing its level turns it on again
--    (the person just asked for that email).
-- 4. store_best_rates(store ids): each store's best % today and its
--    platform, "up to" or not, and the best Avios per £1. Same freshness
--    as the rest of the site: active, read in the last 30 days, retired
--    platforms left out (EverUp drops out by itself 30 days after its last
--    read). Service role only: the platform is subscriber content.
-- 5. my_rate_alerts(): the signed-in person's alerts with the store and
--    today's rate (no platform), for /alerts and the store page.
-- 5b. list_rate_alerts(): every active alert with its owner's confirmed
--    email, for the rate-alerts function (service role only).
-- 6. pg_cron 'rate-alerts-daily' calls the rate-alerts function at 07:30
--    London, after the 07:15 photo of 0067 (fires 06:30 and 07:30 UTC and
--    calls only when it is 7 o'clock in London, as 0040 and 0067).
--
-- The log goes in boost_digest_log with kind = 'rate_alert' (no change to
-- that table: kind has no check; status 'sent' / 'dry_run' / 'failed').
--
-- Order after merge: apply this, deploy `rate-alerts` (verify_jwt =
-- false) and `email-unsubscribe` (it learns the per-alert link). If the
-- job fires before the function exists, the call just gets a 404.
--
-- Rollback:
--   select cron.unschedule('rate-alerts-daily');
--   drop function if exists public.my_rate_alerts();
--   drop function if exists public.list_rate_alerts();
--   drop function if exists public.store_best_rates(uuid[]);
--   drop table if exists public.user_rate_alerts;
--   drop function if exists public.rate_alert_before_insert();
--   drop function if exists public.rate_alert_before_update();
--   alter table public.user_notification_prefs drop column if exists rate_alert_email_enabled;

begin;

-- ── 1. The table ─────────────────────────────────────────────────────────────
create table if not exists public.user_rate_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  kind text not null check (kind in ('pct', 'avios')),
  threshold numeric not null check (threshold > 0 and (kind <> 'pct' or threshold <= 100) and threshold <= 1000),
  is_active boolean not null default true,
  is_above boolean not null default false,
  last_triggered_at timestamptz,
  last_triggered_rate numeric,
  created_at timestamptz not null default now(),
  unique (user_id, store_id, kind)
);

comment on table public.user_rate_alerts is
  'Rate alerts (0068): email the person when the store''s rate today reaches threshold. kind pct = best % (cashback or gift card), avios = Avios per £1 on the Avios eStore. One email per rise: is_above stays true while the rate stays at or above threshold, and goes back to false when it drops below. Written by the person (threshold, is_active) and by the rate-alerts function (the rest).';

create index if not exists user_rate_alerts_store_idx on public.user_rate_alerts (store_id);

alter table public.user_rate_alerts enable row level security;

drop policy if exists rate_alerts_own_select on public.user_rate_alerts;
drop policy if exists rate_alerts_own_insert on public.user_rate_alerts;
drop policy if exists rate_alerts_own_update on public.user_rate_alerts;
drop policy if exists rate_alerts_own_delete on public.user_rate_alerts;
create policy rate_alerts_own_select on public.user_rate_alerts for select to authenticated using (user_id = auth.uid());
create policy rate_alerts_own_insert on public.user_rate_alerts for insert to authenticated with check (user_id = auth.uid());
create policy rate_alerts_own_update on public.user_rate_alerts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy rate_alerts_own_delete on public.user_rate_alerts for delete to authenticated using (user_id = auth.uid());

revoke all on public.user_rate_alerts from public, anon, authenticated;
grant select, delete on public.user_rate_alerts to authenticated;
grant insert (user_id, store_id, kind, threshold, is_active) on public.user_rate_alerts to authenticated;
grant update (threshold, is_active) on public.user_rate_alerts to authenticated;
grant all on public.user_rate_alerts to service_role;

-- ── 3. The email switch ──────────────────────────────────────────────────────
alter table public.user_notification_prefs
  add column if not exists rate_alert_email_enabled boolean not null default true;

comment on column public.user_notification_prefs.rate_alert_email_enabled is
  'Rate-alert emails (0068). Off with "Turn off all emails"; on again when the person adds an alert, turns one back on or changes its level.';

-- ── 2. The limit, and re-arming ──────────────────────────────────────────────
create or replace function public.rate_alert_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pro boolean;
  v_count int;
begin
  -- A signed-in person adds alerts to their own account only. (RLS says
  -- so too, but it checks after this trigger, and the limit's message
  -- would be the wrong answer.) The service role has no auth.uid().
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then
    raise exception using errcode = '42501', message = 'You can only add rate alerts to your own account.';
  end if;
  -- Two tabs adding at once must not both get under the limit.
  perform pg_advisory_xact_lock(hashtextextended('rate_alerts:' || new.user_id::text, 0));
  -- The rule of can_read_pro() (0053), for the alert's owner.
  select coalesce(bool_or(p.subscription_status in ('active', 'trialing') or p.trial_end > now() or p.role = 'admin'), false)
    into v_pro
    from public.user_profiles p
   where p.user_id = new.user_id;
  select count(*) into v_count from public.user_rate_alerts a where a.user_id = new.user_id;
  if v_count >= (case when v_pro then 20 else 1 end) then
    if v_pro then
      raise exception using errcode = 'P0001',
        message = 'You have 20 rate alerts, the most an account can have. Remove one to add another.',
        hint = 'rate_alert_limit_pro';
    else
      raise exception using errcode = 'P0001',
        message = 'Free accounts have 1 rate alert. Start your free trial for up to 20.',
        hint = 'rate_alert_limit_free';
    end if;
  end if;
  new.is_above := false;
  new.last_triggered_at := null;
  new.last_triggered_rate := null;
  update public.user_notification_prefs set rate_alert_email_enabled = true
   where user_id = new.user_id and not rate_alert_email_enabled;
  return new;
end;
$$;

-- A new level, or an alert turned back on, starts armed: the next run
-- emails if the rate is already there.
create or replace function public.rate_alert_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.threshold is distinct from old.threshold or (new.is_active and not old.is_active) then
    new.is_above := false;
    update public.user_notification_prefs set rate_alert_email_enabled = true
     where user_id = new.user_id and not rate_alert_email_enabled;
  end if;
  return new;
end;
$$;

revoke all on function public.rate_alert_before_insert() from public, anon, authenticated;
revoke all on function public.rate_alert_before_update() from public, anon, authenticated;

drop trigger if exists rate_alert_before_insert on public.user_rate_alerts;
create trigger rate_alert_before_insert before insert on public.user_rate_alerts
  for each row execute function public.rate_alert_before_insert();
drop trigger if exists rate_alert_before_update on public.user_rate_alerts;
create trigger rate_alert_before_update before update on public.user_rate_alerts
  for each row execute function public.rate_alert_before_update();

-- ── 4. Today's rate ──────────────────────────────────────────────────────────
create or replace function public.store_best_rates(p_store_ids uuid[])
returns table (
  store_id uuid,
  best_pct numeric,
  pct_platform text,
  pct_offer_table text,
  pct_up_to boolean,
  best_avios numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  with params as (
    select now() - interval '30 days' as fresh,
           -- The retired platforms of 0064 / 0067.
           array['topcashback', 'topcashback-giftcards', 'cheddar', 'airtime']::text[] as retired
  ),
  pct as (
    select c.store_id, c.rate as rate, c.platform, 'cashback'::text as offer_table,
           (coalesce(c.conditions, '') ~* '^\s*up to'
             or (jsonb_typeof(c.rate_breakdown) = 'array' and jsonb_array_length(c.rate_breakdown) > 1)) as up_to
      from public.cashback_offers c, params p
     where c.store_id = any (p_store_ids)
       and c.is_active and c.last_verified_at >= p.fresh
       and lower(c.platform) <> all (p.retired)
       and c.rate > 0
    union all
    select g.store_id, g.discount_pct, g.platform, 'gift_card', false
      from public.gift_card_offers g, params p
     where g.store_id = any (p_store_ids)
       and g.is_active and g.last_verified_at >= p.fresh
       and lower(g.platform) <> all (p.retired)
       and g.discount_pct > 0
  ),
  best as (
    -- The highest; on a tie cashback first, then the platform's name.
    select distinct on (x.store_id) x.store_id, x.rate, x.platform, x.offer_table, x.up_to
      from pct x
     order by x.store_id, x.rate desc, x.offer_table, x.platform
  ),
  avios as (
    select pt.store_id, max(pt.earn_rate) as rate
      from public.point_offers pt, params p
     where pt.store_id = any (p_store_ids)
       and pt.is_active and pt.last_verified_at >= p.fresh
       and lower(pt.airline) like '%avios%'
       and pt.earn_rate > 0
     group by pt.store_id
  )
  select s.id, b.rate, b.platform, b.offer_table, coalesce(b.up_to, false), a.rate
    from (select distinct u.id from unnest(p_store_ids) as u (id)) s
    left join best b on b.store_id = s.id
    left join avios a on a.store_id = s.id
   where b.rate is not null or a.rate is not null;
$$;

revoke all on function public.store_best_rates(uuid[]) from public, anon, authenticated;
grant execute on function public.store_best_rates(uuid[]) to service_role;

comment on function public.store_best_rates(uuid[]) is
  'Each store''s best % today (cashback or gift card, whichever is higher; active, read in the last 30 days, retired platforms out), its platform, "up to" or not, and the best Avios per £1 (0068). Service role only.';

-- ── 5. The person's alerts, for the site ─────────────────────────────────────
create or replace function public.my_rate_alerts()
returns table (
  id uuid,
  store_id uuid,
  store_name text,
  store_slug text,
  kind text,
  threshold numeric,
  is_active boolean,
  is_above boolean,
  last_triggered_at timestamptz,
  last_triggered_rate numeric,
  created_at timestamptz,
  today_rate numeric,
  today_up_to boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.store_id, s.name, s.slug, a.kind, a.threshold, a.is_active, a.is_above,
         a.last_triggered_at, a.last_triggered_rate, a.created_at,
         case a.kind when 'pct' then r.best_pct else r.best_avios end,
         case a.kind when 'pct' then coalesce(r.pct_up_to, false) else false end
    from public.user_rate_alerts a
    join public.stores s on s.id = a.store_id
    left join public.store_best_rates(
      array(select x.store_id from public.user_rate_alerts x where x.user_id = auth.uid())
    ) r on r.store_id = a.store_id
   where a.user_id = auth.uid()
   order by a.created_at;
$$;

revoke all on function public.my_rate_alerts() from public, anon;
grant execute on function public.my_rate_alerts() to authenticated, service_role;

comment on function public.my_rate_alerts() is
  'The signed-in person''s rate alerts with the store and today''s rate (no platform) (0068).';

-- ── 5b. Every active alert, for the rate-alerts function ─────────────────────
-- With the owner's confirmed email, name, the can_read_pro() rule and the
-- email switch (an account with no preference row counts as on).
create or replace function public.list_rate_alerts()
returns table (
  id uuid,
  user_id uuid,
  email text,
  name text,
  can_see_pro boolean,
  emails_on boolean,
  store_id uuid,
  store_name text,
  store_slug text,
  kind text,
  threshold numeric,
  is_above boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.user_id, u.email::text,
         coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
         coalesce((select bool_or(up.subscription_status in ('active', 'trialing') or up.trial_end > now() or up.role = 'admin')
                     from public.user_profiles up where up.user_id = a.user_id), false),
         coalesce(p.rate_alert_email_enabled, true),
         a.store_id, s.name, s.slug, a.kind, a.threshold, a.is_above, a.created_at
    from public.user_rate_alerts a
    join auth.users u on u.id = a.user_id
    join public.stores s on s.id = a.store_id
    left join public.user_notification_prefs p on p.user_id = a.user_id
   where a.is_active
     and u.email is not null
     and u.email_confirmed_at is not null
   order by a.user_id, a.created_at;
$$;

revoke all on function public.list_rate_alerts() from public, anon, authenticated;
grant execute on function public.list_rate_alerts() to service_role;

-- ── 6. The 07:30 run ─────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.schedule(
      'rate-alerts-daily',
      '30 6,7 * * *',
      $job$
      SELECT net.http_post(
        url := 'https://ffowgyjdbgkphsflxybk.supabase.co/functions/v1/rate-alerts',
        headers := jsonb_build_object(
          'Authorization', 'Bearer ' || s.decrypted_secret,
          'Content-Type', 'application/json'
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 60000
      )
      FROM vault.decrypted_secrets s
      WHERE s.name = 'service_role_key'
        AND extract(hour from now() AT TIME ZONE 'Europe/London') = 7;
      $job$
    );
  end if;
end $$;

-- ── Checks ───────────────────────────────────────────────────────────────────
do $$
begin
  if has_table_privilege('anon', 'public.user_rate_alerts', 'select') then
    raise exception 'anon can read user_rate_alerts';
  end if;
  if has_column_privilege('authenticated', 'public.user_rate_alerts', 'is_above', 'update') then
    raise exception 'authenticated can write is_above';
  end if;
  if has_function_privilege('authenticated', 'public.store_best_rates(uuid[])', 'execute')
     or has_function_privilege('anon', 'public.store_best_rates(uuid[])', 'execute') then
    raise exception 'store_best_rates is open to the site';
  end if;
  if has_function_privilege('anon', 'public.my_rate_alerts()', 'execute') then
    raise exception 'anon can execute my_rate_alerts';
  end if;
end $$;

commit;
