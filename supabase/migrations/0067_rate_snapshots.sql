-- 0067: a daily photo of every rate, so the rate history is exact
-- (handover docs/HANDOVER_CLAUDE_CODE_2026-12-18b-foto-diaria-das-taxas.md).
--
-- The handover calls this migration "0065"; 0065 (rate_changes) and 0066
-- (daily email) were taken in the meantime, so it is 0067. It needs 0065
-- (store_rate_history below keeps reading rate_changes): apply 0065 first.
--
-- Why: store_rate_history (0064) drew each day from booster_events, which
-- only records a boost starting or ending. Boots on Quidco: left its boost
-- on 01/12 at 1.5%, Quidco shows 6% today, so the chart drew 1.5% for 17
-- days that were most likely 6%.
--
-- 1. rate_snapshots: one row per store, source and London day, with the
--    rate read that day. Signed-in users read it; only snapshot_rates()
--    writes it.
-- 2. snapshot_rates(): today's photo of every active offer read today
--    (last_verified_at on today's London date), retired platforms left
--    out. Runs again on the same day without duplicating (on conflict
--    update). Deletes photos older than 400 days. pg_cron runs it at
--    07:15 London time (the 03:00 round ends about 05:45, the 04:30 one
--    before that).
-- 3. store_rate_history: from the first day with a photo (any store), a
--    day's rate is that source's photo; a day without one keeps the last
--    photo for up to 3 days, then the line stops. Before the first photo,
--    as before (booster_events and rate_changes). Today is still the
--    offer's live rate, as on the store page. Boosts are still counted
--    from booster_events.
--
-- Rollback:
--   select cron.unschedule('rate-snapshot-daily');
--   drop function if exists public.snapshot_rates();
--   re-run Part 2 of 0065 (store_rate_history);
--   drop table if exists public.rate_snapshots;

-- ── 1. rate_snapshots ──────────────────────────────────────────────────

create table if not exists public.rate_snapshots (
  day date not null,
  store_id uuid not null,
  offer_table text not null check (offer_table in ('cashback', 'gift_card', 'points')),
  platform text not null,
  rate numeric not null,
  taken_at timestamptz not null default now(),
  primary key (day, store_id, offer_table, platform)
);

create index if not exists rate_snapshots_store_day_idx on public.rate_snapshots (store_id, day);

comment on table public.rate_snapshots is
  'Daily photo of every active offer read that day (0067): cashback_offers.rate, gift_card_offers.discount_pct, point_offers.earn_rate (platform = the airline). day is the London date. Written by snapshot_rates() only; kept 400 days.';

alter table public.rate_snapshots enable row level security;
drop policy if exists rate_snapshots_signed_in_read on public.rate_snapshots;
create policy rate_snapshots_signed_in_read on public.rate_snapshots
  for select to authenticated using (true);
revoke all on public.rate_snapshots from anon, authenticated;
grant select on public.rate_snapshots to authenticated;
grant select on public.rate_snapshots to service_role;

-- ── 2. snapshot_rates() ────────────────────────────────────────────────

create or replace function public.snapshot_rates()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Europe/London')::date;
  written integer;
begin
  insert into public.rate_snapshots as s (day, store_id, offer_table, platform, rate, taken_at)
  select distinct on (o.store_id, o.ot, o.platform)
         today, o.store_id, o.ot, o.platform, o.rate, now()
    from (
      select c.store_id, 'cashback'::text as ot, c.platform, c.rate, c.last_verified_at
        from public.cashback_offers c where c.is_active
      union all
      select g.store_id, 'gift_card', g.platform, g.discount_pct, g.last_verified_at
        from public.gift_card_offers g where g.is_active
      union all
      select p.store_id, 'points', p.airline, p.earn_rate, p.last_verified_at
        from public.point_offers p where p.is_active
    ) o
   where o.store_id is not null
     and o.platform is not null
     and o.rate is not null
     and (o.last_verified_at at time zone 'Europe/London')::date = today
     -- The retired platforms of 0064.
     and lower(o.platform) <> all (array['topcashback', 'topcashback-giftcards', 'cheddar', 'airtime'])
   -- Two offers for one store and source: the one read last.
   order by o.store_id, o.ot, o.platform, o.last_verified_at desc
  on conflict (day, store_id, offer_table, platform)
  do update set rate = excluded.rate, taken_at = excluded.taken_at;
  get diagnostics written = row_count;

  delete from public.rate_snapshots where day < today - 400;
  return written;
end;
$$;

revoke execute on function public.snapshot_rates() from public, anon, authenticated;
grant execute on function public.snapshot_rates() to service_role;

comment on function public.snapshot_rates() is
  'Today''s photo of every active offer read today into rate_snapshots (0067). Returns the rows written. Safe to run again on the same day.';

-- 07:15 London time all year: pg_cron works in UTC, so it fires at 06:15
-- and 07:15 UTC and only the run at 07 London time takes the photo.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'rate-snapshot-daily',
      '15 6,7 * * *',
      $job$ select public.snapshot_rates() where extract(hour from now() at time zone 'Europe/London') = 7; $job$
    );
  end if;
end $$;

-- ── 3. store_rate_history ──────────────────────────────────────────────
--
-- The 0065 function, with the photos on top. security invoker, as before.

create or replace function public.store_rate_history(p_store_id uuid, p_days int default 90)
returns table (day date, offer_table text, platform text, unit text, rate numeric, boosts int)
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select (now() at time zone 'Europe/London')::date as today,
           greatest(1, least(coalesce(p_days, 90), 400)) as n,
           array['topcashback', 'topcashback-giftcards', 'cheddar', 'airtime']::text[] as retired,
           -- The first day with a photo, any store: from then on, photos.
           (select min(rs.day) from public.rate_snapshots rs) as first_snap
  ),
  days as (
    select (p.today - g.i)::date as day
      from params p, generate_series(0, p.n - 1) as g(i)
     where (p.today - g.i) >= date '2026-06-01'
  ),
  ev as (
    select e.offer_table as ot, e.platform, e.event, e.old_rate, e.new_rate, e.detected_at,
           (e.detected_at at time zone 'Europe/London')::date as eday
      from (
        select b.offer_table, b.platform, b.event, b.old_rate, b.new_rate, b.detected_at
          from public.booster_events b where b.store_id = p_store_id
        union all
        select r.offer_table, r.platform, 'rate_change', r.old_rate, r.new_rate, r.changed_at
          from public.rate_changes r where r.store_id = p_store_id
      ) e, params p
     where lower(e.platform) <> all (p.retired)
  ),
  snaps as (
    select s.offer_table as ot, s.platform, s.day, s.rate
      from public.rate_snapshots s, params p
     where s.store_id = p_store_id
       and lower(s.platform) <> all (p.retired)
  ),
  offers as (
    select distinct on (o.ot, o.platform) o.ot, o.platform, o.rate, o.is_active, o.last_verified_at
      from (
        select 'cashback'::text as ot, c.platform, c.rate, c.is_active, c.last_verified_at
          from public.cashback_offers c where c.store_id = p_store_id
        union all
        select 'gift_card', g.platform, g.discount_pct, g.is_active, g.last_verified_at
          from public.gift_card_offers g where g.store_id = p_store_id
        union all
        select 'points', pt.airline, pt.earn_rate, pt.is_active, pt.last_verified_at
          from public.point_offers pt where pt.store_id = p_store_id
      ) o, params p
     where lower(o.platform) <> all (p.retired)
     order by o.ot, o.platform, o.is_active desc, o.last_verified_at desc nulls last
  ),
  sources as (
    select s.ot, s.platform, o.rate as offer_rate, o.is_active, o.last_verified_at,
           (select max(ev.eday) from ev where ev.ot = s.ot and ev.platform = s.platform) as last_eday,
           (select max(snaps.day) from snaps where snaps.ot = s.ot and snaps.platform = s.platform) as last_sday
      from (
        select ev.ot, ev.platform from ev
        union select snaps.ot, snaps.platform from snaps
        union select offers.ot, offers.platform from offers
      ) s
      left join offers o on o.ot = s.ot and o.platform = s.platform
  ),
  kept as (
    select s.*,
           least(
             (select today from params),
             greatest(s.last_eday, s.last_sday, (s.last_verified_at at time zone 'Europe/London')::date)
           ) as end_day
      from sources s
     where s.last_eday is not null
        or s.last_sday is not null
        or (s.is_active and s.last_verified_at >= now() - interval '30 days')
  ),
  daily as (
    select d.day, k.ot, k.platform,
           case
             -- The last day: the offer's own rate, as on the store page.
             when k.offer_rate is not null
                  and ((k.last_eday is null and k.last_sday is null) or d.day = k.end_day) then k.offer_rate
             -- From the first photo on: the photo, or the last one up to 3
             -- days back; after that, no line.
             when p.first_snap is not null and d.day >= p.first_snap then sn.rate
             when le.found then le.new_rate
             else fe.old_rate
           end as rate,
           (select count(*)::int from ev
             where ev.ot = k.ot and ev.platform = k.platform
               and ev.eday = d.day and ev.event = 'entered_boost') as boosts
      from kept k
      cross join params p
      join days d on d.day <= k.end_day
      left join lateral (
        select snaps.rate from snaps
         where snaps.ot = k.ot and snaps.platform = k.platform
           and snaps.day <= d.day and snaps.day >= d.day - 3
         order by snaps.day desc limit 1
      ) sn on true
      left join lateral (
        select true as found, ev.new_rate from ev
         where ev.ot = k.ot and ev.platform = k.platform and ev.eday <= d.day
         order by ev.detected_at desc limit 1
      ) le on true
      left join lateral (
        select ev.old_rate from ev
         where ev.ot = k.ot and ev.platform = k.platform
         order by ev.detected_at asc limit 1
      ) fe on true
  )
  select daily.day, daily.ot, daily.platform,
         case when daily.ot = 'points' then 'points' else 'pct' end,
         daily.rate, daily.boosts
    from daily
   where daily.rate is not null
   order by daily.ot, daily.platform, daily.day;
$$;

revoke execute on function public.store_rate_history(uuid, int) from public, anon;
grant execute on function public.store_rate_history(uuid, int) to authenticated, service_role;

comment on function public.store_rate_history(uuid, int) is
  'Daily rate per source for one store: rate_snapshots from the first photo on, before that booster_events and rate_changes (0064, 0065, 0067). Signed-in users only.';

do $$
begin
  if has_function_privilege('anon', 'public.store_rate_history(uuid, int)', 'execute') then
    raise exception 'anon can execute store_rate_history';
  end if;
  if has_table_privilege('anon', 'public.rate_snapshots', 'select') then
    raise exception 'anon can read rate_snapshots';
  end if;
  if has_function_privilege('authenticated', 'public.snapshot_rates()', 'execute') then
    raise exception 'authenticated can execute snapshot_rates';
  end if;
end $$;
