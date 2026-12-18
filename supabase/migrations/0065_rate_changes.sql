-- 0065: record every rate change (owner, 18/12/2026: "Gravar todas as
-- taxas"), and read it in store_rate_history (0064).
--
-- Until now the only record of a rate over time was booster_events. Its
-- triggers (track_cashback_booster_change, track_giftcard_booster_change,
-- track_points_booster_change) write an event when an offer ENTERS or
-- LEAVES a boost, or moves more than 0.5 while boosted; a change outside a
-- boost writes nothing. Checked on 18/12/2026: for 357 of the 743 active
-- Quidco offers with events, today's rate is not the last event's
-- new_rate (Boots: left its boost on 01/12 at 1.5%, Quidco shows 6%).
--
-- Part 1: rate_changes gets one row each time an offer's rate is set or
-- changes, boosted or not. booster_events and its triggers are NOT
-- touched: the boost digest, Hot deals and onboarding read them as they
-- are. Nothing is back-filled: the history before this migration still
-- comes from booster_events only.
--
-- Part 2: store_rate_history is the 0064 function with one change: its
-- events are booster_events and rate_changes together. Every rule of 0064
-- stays (today's rate on the last day, first event's old_rate before it,
-- no line past the offer's last read, retired platforms left out).

-- ── Part 1: rate_changes ────────────────────────────────────────────────

create table if not exists public.rate_changes (
  id bigint generated always as identity primary key,
  store_id uuid not null,
  offer_table text not null check (offer_table in ('cashback', 'gift_card', 'points')),
  platform text not null,
  old_rate numeric,
  new_rate numeric not null,
  changed_at timestamptz not null default now()
);

create index if not exists rate_changes_store_changed_idx
  on public.rate_changes (store_id, changed_at desc);

comment on table public.rate_changes is
  'Every rate an offer was set to (0065): cashback_offers.rate, gift_card_offers.discount_pct, point_offers.earn_rate. Written by triggers only.';

-- Signed-in users read it, like booster_events (0062); nobody writes but
-- the triggers.
alter table public.rate_changes enable row level security;
drop policy if exists rate_changes_signed_in_read on public.rate_changes;
create policy rate_changes_signed_in_read on public.rate_changes
  for select to authenticated using (true);
revoke all on public.rate_changes from anon, authenticated;
grant select on public.rate_changes to authenticated;
grant select on public.rate_changes to service_role;

-- One function for the three tables. Arguments: the rate column, the
-- platform column, the offer_table name.
create or replace function public.track_rate_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rate_col text := tg_argv[0];
  platform_col text := tg_argv[1];
  new_row jsonb := to_jsonb(new);
  old_row jsonb;
  new_rate numeric := (new_row ->> rate_col)::numeric;
  old_rate numeric;
begin
  if new.store_id is null or new_rate is null or (new_row ->> platform_col) is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    old_row := to_jsonb(old);
    -- Same offer (same store and platform): its old rate. Moved to another
    -- store or platform: a new line, no old rate.
    if old.store_id is not distinct from new.store_id
       and (old_row ->> platform_col) is not distinct from (new_row ->> platform_col) then
      old_rate := (old_row ->> rate_col)::numeric;
      if old_rate is not distinct from new_rate then
        return new;
      end if;
    end if;
  end if;
  insert into public.rate_changes (store_id, offer_table, platform, old_rate, new_rate)
  values (new.store_id, tg_argv[2], new_row ->> platform_col, old_rate, new_rate);
  return new;
end;
$$;

revoke execute on function public.track_rate_change() from public, anon, authenticated;

-- The WHEN clauses keep the function off the thousands of daily updates
-- that only touch last_verified_at (about 1.2 million since June).
drop trigger if exists cashback_rate_change_ins on public.cashback_offers;
create trigger cashback_rate_change_ins after insert on public.cashback_offers
  for each row execute function public.track_rate_change('rate', 'platform', 'cashback');
drop trigger if exists cashback_rate_change_upd on public.cashback_offers;
create trigger cashback_rate_change_upd after update on public.cashback_offers
  for each row
  when (old.rate is distinct from new.rate or old.platform is distinct from new.platform
        or old.store_id is distinct from new.store_id)
  execute function public.track_rate_change('rate', 'platform', 'cashback');

drop trigger if exists gift_card_rate_change_ins on public.gift_card_offers;
create trigger gift_card_rate_change_ins after insert on public.gift_card_offers
  for each row execute function public.track_rate_change('discount_pct', 'platform', 'gift_card');
drop trigger if exists gift_card_rate_change_upd on public.gift_card_offers;
create trigger gift_card_rate_change_upd after update on public.gift_card_offers
  for each row
  when (old.discount_pct is distinct from new.discount_pct or old.platform is distinct from new.platform
        or old.store_id is distinct from new.store_id)
  execute function public.track_rate_change('discount_pct', 'platform', 'gift_card');

drop trigger if exists points_rate_change_ins on public.point_offers;
create trigger points_rate_change_ins after insert on public.point_offers
  for each row execute function public.track_rate_change('earn_rate', 'airline', 'points');
drop trigger if exists points_rate_change_upd on public.point_offers;
create trigger points_rate_change_upd after update on public.point_offers
  for each row
  when (old.earn_rate is distinct from new.earn_rate or old.airline is distinct from new.airline
        or old.store_id is distinct from new.store_id)
  execute function public.track_rate_change('earn_rate', 'airline', 'points');

-- ── Part 2: store_rate_history ──────────────────────────────────────────
--
-- security invoker: it reads with the caller's rights, so the rules of
-- 0062 apply (signed-in users only; inactive offers are not visible to
-- them, so a source whose offer was switched off ends at its last event).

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
           array['topcashback', 'topcashback-giftcards', 'cheddar', 'airtime']::text[] as retired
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
           (select max(ev.eday) from ev where ev.ot = s.ot and ev.platform = s.platform) as last_eday
      from (select ev.ot, ev.platform from ev union select offers.ot, offers.platform from offers) s
      left join offers o on o.ot = s.ot and o.platform = s.platform
  ),
  kept as (
    select s.*,
           least(
             (select today from params),
             greatest(s.last_eday, (s.last_verified_at at time zone 'Europe/London')::date)
           ) as end_day
      from sources s
     where s.last_eday is not null
        or (s.is_active and s.last_verified_at >= now() - interval '30 days')
  ),
  daily as (
    select d.day, k.ot, k.platform,
           case
             when k.offer_rate is not null
                  and (k.last_eday is null or d.day = k.end_day) then k.offer_rate
             when le.found then le.new_rate
             else fe.old_rate
           end as rate,
           (select count(*)::int from ev
             where ev.ot = k.ot and ev.platform = k.platform
               and ev.eday = d.day and ev.event = 'entered_boost') as boosts
      from kept k
      join days d on d.day <= k.end_day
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
  'Daily rate per source for one store, from booster_events and rate_changes (0064, 0065). Signed-in users only.';

do $$
begin
  if has_function_privilege('anon', 'public.store_rate_history(uuid, int)', 'execute') then
    raise exception 'anon can execute store_rate_history';
  end if;
  if has_table_privilege('anon', 'public.rate_changes', 'select') then
    raise exception 'anon can read rate_changes';
  end if;
end $$;
