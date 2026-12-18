-- 0070 — Push notifications on the phone (handover
-- docs/HANDOVER_CLAUDE_CODE_2026-12-18e-app-instalavel-e-push.md).
--
-- 1. push_subscriptions: one row per device that said yes (the browser's
--    PushSubscription). Each person reads, adds and removes their own;
--    10 devices per account (before-insert trigger). The same device
--    subscribing again (same endpoint) replaces its old row, whoever it
--    belonged to: the browser has one subscription.
-- 2. user_notification_prefs: push_boost_enabled and
--    push_rate_alert_enabled (on by default; nothing is sent without a
--    device in push_subscriptions).
-- 3. get_vapid_keys(): the two VAPID keys from the Vault (names
--    vapid_public_key, vapid_private_key), service role only. The private
--    key never leaves the database except to the push-notify and
--    rate-alerts functions.
-- 4. list_push_users(): everyone with a device, their switches and the
--    can_read_pro() rule (0053), service role only.
-- 5. pg_cron 'push-notify-daily' at 08:05 London: '5 7,8 * * *' plus the
--    London-hour check (as 0040 / 0067; pg_cron runs in UTC).
--
-- Order after merge (Cowork):
--   1. apply this migration;
--   2. store the VAPID keys in the Vault (vapid_public_key,
--      vapid_private_key) and set VITE_VAPID_PUBLIC_KEY on Vercel;
--   3. deploy push-notify (verify_jwt = false) and rate-alerts;
--   4. call push-notify?dry_run=1.
--
-- Rollback:
--   select cron.unschedule('push-notify-daily');
--   drop function public.list_push_users();
--   drop function public.get_vapid_keys();
--   drop table public.push_subscriptions;
--   drop function public.push_subscription_before_insert();
--   alter table public.user_notification_prefs
--     drop column push_boost_enabled, drop column push_rate_alert_enabled;

begin;

-- ── 1. Devices ───────────────────────────────────────────────────────────────
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 2048),
  p256dh text not null check (length(p256dh) between 1 and 200),
  auth text not null check (length(auth) between 1 and 100),
  user_agent text check (length(user_agent) <= 512),
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  fail_count int not null default 0
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

comment on table public.push_subscriptions is
  'One row per device that turned push on (0070). The push-notify and rate-alerts functions send to these; a 404/410 from the push service, or 5 failures in a row, removes the row.';

alter table public.push_subscriptions enable row level security;

drop policy if exists push_subscriptions_own_select on public.push_subscriptions;
create policy push_subscriptions_own_select on public.push_subscriptions
  for select to authenticated using (user_id = auth.uid());
drop policy if exists push_subscriptions_own_insert on public.push_subscriptions;
create policy push_subscriptions_own_insert on public.push_subscriptions
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists push_subscriptions_own_delete on public.push_subscriptions;
create policy push_subscriptions_own_delete on public.push_subscriptions
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
grant insert (user_id, endpoint, p256dh, auth, user_agent) on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

create or replace function public.push_subscription_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  -- A signed-in person adds devices to their own account only (RLS checks
  -- after this trigger). The service role has no auth.uid().
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then
    raise exception using errcode = '42501', message = 'You can only add devices to your own account.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('push_subscriptions:' || new.user_id::text, 0));
  -- The same browser subscribing again: its old row goes (one browser,
  -- one subscription, even after another person signs in on it).
  delete from public.push_subscriptions where endpoint = new.endpoint;
  select count(*) into v_count from public.push_subscriptions where user_id = new.user_id;
  if v_count >= 10 then
    raise exception using errcode = 'P0001',
      message = 'You have 10 devices with alerts on, the most an account can have. Remove one to add this one.',
      hint = 'push_device_limit';
  end if;
  new.created_at := now();
  new.last_success_at := null;
  new.fail_count := 0;
  return new;
end;
$$;

revoke all on function public.push_subscription_before_insert() from public, anon, authenticated;

drop trigger if exists push_subscription_before_insert on public.push_subscriptions;
create trigger push_subscription_before_insert before insert on public.push_subscriptions
  for each row execute function public.push_subscription_before_insert();

-- ── 2. The two switches ──────────────────────────────────────────────────────
alter table public.user_notification_prefs
  add column if not exists push_boost_enabled boolean not null default true,
  add column if not exists push_rate_alert_enabled boolean not null default true;

comment on column public.user_notification_prefs.push_boost_enabled is
  'Push: "Boosts on my favourites", at most one a day at 08:05 (0070). Only for people with a device in push_subscriptions.';
comment on column public.user_notification_prefs.push_rate_alert_enabled is
  'Push: "My rate alerts", sent with the rate-alert email at 07:30 (0070).';

-- ── 3. VAPID keys ────────────────────────────────────────────────────────────
create or replace function public.get_vapid_keys()
returns table (public_key text, private_key text)
language sql
stable
security definer
set search_path = ''
as $$
  select (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'vapid_public_key' limit 1),
         (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'vapid_private_key' limit 1);
$$;

revoke all on function public.get_vapid_keys() from public, anon, authenticated;
grant execute on function public.get_vapid_keys() to service_role;

comment on function public.get_vapid_keys() is
  'The VAPID keys from the Vault (vapid_public_key, vapid_private_key) for the push-notify and rate-alerts functions (0070). Service role only.';

-- ── 4. Who has a device ──────────────────────────────────────────────────────
create or replace function public.list_push_users()
returns table (
  user_id uuid,
  can_see_pro boolean,
  boost_on boolean,
  rate_alert_on boolean,
  devices int
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.user_id,
         coalesce((select bool_or(up.subscription_status in ('active', 'trialing') or up.trial_end > now() or up.role = 'admin')
                     from public.user_profiles up where up.user_id = d.user_id), false),
         coalesce(p.push_boost_enabled, true),
         coalesce(p.push_rate_alert_enabled, true),
         d.devices
    from (select ps.user_id, count(*)::int as devices from public.push_subscriptions ps group by ps.user_id) d
    left join public.user_notification_prefs p on p.user_id = d.user_id
   order by d.user_id;
$$;

revoke all on function public.list_push_users() from public, anon, authenticated;
grant execute on function public.list_push_users() to service_role;

-- ── 5. The 08:05 run ─────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.schedule(
      'push-notify-daily',
      '5 7,8 * * *',
      $job$
      SELECT net.http_post(
        url := 'https://ffowgyjdbgkphsflxybk.supabase.co/functions/v1/push-notify',
        headers := jsonb_build_object(
          'Authorization', 'Bearer ' || s.decrypted_secret,
          'Content-Type', 'application/json'
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 60000
      )
      FROM vault.decrypted_secrets s
      WHERE s.name = 'service_role_key'
        AND extract(hour from now() AT TIME ZONE 'Europe/London') = 8;
      $job$
    );
  end if;
end $$;

-- ── Checks ───────────────────────────────────────────────────────────────────
do $$
begin
  if has_table_privilege('anon', 'public.push_subscriptions', 'select') then
    raise exception 'anon can read push_subscriptions';
  end if;
  if has_table_privilege('authenticated', 'public.push_subscriptions', 'update') then
    raise exception 'authenticated can update push_subscriptions';
  end if;
  if has_function_privilege('authenticated', 'public.get_vapid_keys()', 'execute')
     or has_function_privilege('anon', 'public.get_vapid_keys()', 'execute') then
    raise exception 'get_vapid_keys is open to the site';
  end if;
  if has_function_privilege('authenticated', 'public.list_push_users()', 'execute')
     or has_function_privilege('anon', 'public.list_push_users()', 'execute') then
    raise exception 'list_push_users is open to the site';
  end if;
end $$;

commit;
