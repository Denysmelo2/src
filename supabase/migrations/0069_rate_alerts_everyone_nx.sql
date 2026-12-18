-- 0069 — Rate alerts: 20 for everyone, and NX in today's rate
-- (owner, 18/12/2026, after 0068).
--
-- 1. The limit is 20 alerts for every account, subscriber or not (0068 gave
--    free accounts 1). The rate-alerts function now checks every active
--    alert of every account. The free email stays the free version (store,
--    today's rate and the level; no platform, no route).
--
-- 2. NX in today's rate. The robot's "NX Rewards" rows already count (1,548
--    stores on 18/12/2026). New here: a store marked in_nx_network that has
--    no NX row at all yet counts NX's 10% (the floor the site and the daily
--    email use), until the robot reads it. A store whose NX row the robot
--    turned off does NOT get the 10% back: NX dropped it (99 stores on
--    18/12/2026, all with a turned-off row).
--
-- Order: apply this migration; then deploy rate-alerts again (its free
-- one-alert rule is gone). Nothing else changes.
--
-- Rollback: apply 0068's rate_alert_before_insert() and store_best_rates()
-- again (sections 2 and 4 of 0068).

begin;

-- ── 1. 20 alerts for everyone ────────────────────────────────────────────────
create or replace function public.rate_alert_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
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
  select count(*) into v_count from public.user_rate_alerts a where a.user_id = new.user_id;
  if v_count >= 20 then
    -- The hint keeps 0068's name, so the site reads it the same way.
    raise exception using errcode = 'P0001',
      message = 'You have 20 rate alerts, the most an account can have. Remove one to add another.',
      hint = 'rate_alert_limit_pro';
  end if;
  new.is_above := false;
  new.last_triggered_at := null;
  new.last_triggered_rate := null;
  update public.user_notification_prefs set rate_alert_email_enabled = true
   where user_id = new.user_id and not rate_alert_email_enabled;
  return new;
end;
$$;

revoke all on function public.rate_alert_before_insert() from public, anon, authenticated;

-- ── 2. Today's rate, with NX ─────────────────────────────────────────────────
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
    union all
    -- NX's 10% for a store in the NX network the robot has not read yet
    -- (no NX row at all). A turned-off row means NX dropped the store.
    select s.id, 10::numeric, 'NX Rewards', 'cashback', false
      from public.stores s
     where s.id = any (p_store_ids)
       and s.in_nx_network
       and not exists (
         select 1 from public.cashback_offers c
          where c.store_id = s.id and lower(c.platform) = 'nx rewards'
       )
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
  'Each store''s best % today (cashback or gift card, whichever is higher; active, read in the last 30 days, retired platforms out; NX''s 10% for an NX-network store with no NX row yet), its platform, "up to" or not, and the best Avios per £1 (0068, 0069). Service role only.';

-- ── Checks ───────────────────────────────────────────────────────────────────
do $$
begin
  if has_function_privilege('authenticated', 'public.store_best_rates(uuid[])', 'execute')
     or has_function_privilege('anon', 'public.store_best_rates(uuid[])', 'execute') then
    raise exception 'store_best_rates is open to the site';
  end if;
end $$;

commit;
