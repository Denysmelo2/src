-- 0064: a store's rate history, one row per day and source
-- (handover 18/12/2026, "Histórico de taxas por loja").
--
-- No new table: booster_events (21,053 events since 01/06/2026) already
-- holds every change the triggers see. The rate of a day is the
-- new_rate of the source's last event up to the end of that day.
--
-- What the triggers see, and what they don't. track_cashback_booster_change,
-- track_giftcard_booster_change and track_points_booster_change write an
-- event when an offer ENTERS or LEAVES a boost, or moves more than 0.5
-- while boosted. A change outside a boost writes nothing. Checked on
-- 18/12/2026: for 357 of the 743 active Quidco offers with events, today's
-- rate is not the last event's new_rate (Boots: left its boost on 01/12 at
-- 1.5%, Quidco shows 6% today). So:
--   * the LAST day of each source is today's rate from the offer table,
--     never the last event's, so "today" matches the rest of the site;
--   * between events the line holds the last event's rate.
-- The page says so under the chart.
--
-- Per source (offer_table + platform):
--   * before its first event: that event's old_rate (null when the offer
--     arrived already boosted: no line before it);
--   * after its last event: the last event's new_rate, then today's rate
--     on the last day;
--   * no event at all: today's rate on every day, only when the offer is
--     active and was read in the last 30 days;
--   * the line never goes past the day the offer was last read. EverUp
--     (no robot since 11/12/2026) stops on 11/12 instead of being
--     stretched to today.
-- Left out: retired platforms (TopCashback, TopCashback gift cards,
-- Cheddar, Airtime), the same list as src/lib/rateHistory.js.
-- Days are London days, from 01/06/2026 (where the events start), at most
-- p_days back (1 to 400; "Since June" asks for more than 200 from 18/12).
--
-- Units: cashback and gift cards in %, points in points per £1 (platform
-- is the airline, e.g. 'British Airways Avios').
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
      from public.booster_events e, params p
     where e.store_id = p_store_id
       and lower(e.platform) <> all (p.retired)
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
  'Daily rate per source for one store, from booster_events (0064). Signed-in users only.';

do $$
begin
  if has_function_privilege('anon', 'public.store_rate_history(uuid, int)', 'execute') then
    raise exception 'anon can execute store_rate_history';
  end if;
end $$;
