-- 0062: the rate tables can only be read by signed-in users (17/12/2026).
--
-- Until now a visitor with no login could read every offer straight from
-- the API with the site's publishable key (it is in every browser that
-- opens snapgain.uk): 5,596 active cashback rates, gift-card discounts,
-- Avios rates, boosts and so on. No page showed them, but anyone who can
-- program could copy the whole rate base. The owner asked to close it.
--
-- What changes, table by table: the anon read policy goes, an identical
-- one for `authenticated` takes its place (same condition), and anon
-- loses SELECT on the table. Signed-in pages read exactly what they read
-- before.
--
-- Not changed (no rates in them, and public pages use them): stores,
-- platform, miles_programs, platforms_explained, ebook_chapters.
-- The robots and Edge Functions use the service role, which RLS doesn't
-- touch. The landing page's "best route of one store" now goes through
-- the public-best-route Edge Function, which sends back one route only.
--
-- Run once; running it again changes nothing.

begin;

-- cashback_offers
drop policy if exists cashback_offers_public_read on public.cashback_offers;
drop policy if exists cashback_offers_signed_in_read on public.cashback_offers;
create policy cashback_offers_signed_in_read on public.cashback_offers
  for select to authenticated using (is_active);
revoke select on public.cashback_offers from anon;

-- point_offers
drop policy if exists point_offers_public_read on public.point_offers;
drop policy if exists point_offers_signed_in_read on public.point_offers;
create policy point_offers_signed_in_read on public.point_offers
  for select to authenticated using (is_active);
revoke select on public.point_offers from anon;

-- gift_card_offers
drop policy if exists gift_card_offers_public_read on public.gift_card_offers;
drop policy if exists gift_card_offers_signed_in_read on public.gift_card_offers;
create policy gift_card_offers_signed_in_read on public.gift_card_offers
  for select to authenticated using (is_active);
revoke select on public.gift_card_offers from anon;

-- point_bonus_offers
drop policy if exists point_bonus_offers_public_read on public.point_bonus_offers;
drop policy if exists point_bonus_offers_signed_in_read on public.point_bonus_offers;
create policy point_bonus_offers_signed_in_read on public.point_bonus_offers
  for select to authenticated using (is_active);
revoke select on public.point_bonus_offers from anon;

-- student_offers
drop policy if exists student_offers_public_read on public.student_offers;
drop policy if exists student_offers_signed_in_read on public.student_offers;
create policy student_offers_signed_in_read on public.student_offers
  for select to authenticated using (is_active);
revoke select on public.student_offers from anon;

-- curated_strategies (today's returns are worked out from the offers)
drop policy if exists "curated_strategies read" on public.curated_strategies;
drop policy if exists curated_strategies_signed_in_read on public.curated_strategies;
create policy curated_strategies_signed_in_read on public.curated_strategies
  for select to authenticated using (is_active = true);
revoke select on public.curated_strategies from anon;

-- booster_events (old and new rate of every boost)
drop policy if exists booster_events_public_read on public.booster_events;
drop policy if exists booster_events_signed_in_read on public.booster_events;
create policy booster_events_signed_in_read on public.booster_events
  for select to authenticated using (true);
revoke select on public.booster_events from anon;

-- hot_deals
drop policy if exists hot_deals_public_read on public.hot_deals;
drop policy if exists hot_deals_signed_in_read on public.hot_deals;
create policy hot_deals_signed_in_read on public.hot_deals
  for select to authenticated
  using (is_active and (valid_from is null or valid_from <= now()) and (valid_to is null or valid_to > now()));
revoke select on public.hot_deals from anon;

-- Older rate tables the site no longer reads (the robots write them with
-- the service role): closed the same way.
drop policy if exists cashback_rates_public_read on public.cashback_rates;
drop policy if exists cashback_rates_signed_in_read on public.cashback_rates;
create policy cashback_rates_signed_in_read on public.cashback_rates
  for select to authenticated using (coalesce(is_active, true));
revoke select on public.cashback_rates from anon;

drop policy if exists offers_public_read on public.offers;
drop policy if exists offers_signed_in_read on public.offers;
create policy offers_signed_in_read on public.offers
  for select to authenticated using (is_active);
revoke select on public.offers from anon;

drop policy if exists promotions_public_read on public.promotions;
drop policy if exists promotions_signed_in_read on public.promotions;
create policy promotions_signed_in_read on public.promotions
  for select to authenticated using (expires_at is null or expires_at > now());
revoke select on public.promotions from anon;

drop policy if exists rate_history_public_read on public.rate_history;
drop policy if exists rate_history_signed_in_read on public.rate_history;
create policy rate_history_signed_in_read on public.rate_history
  for select to authenticated using (true);
revoke select on public.rate_history from anon;

drop policy if exists reward_options_public_read on public.reward_options;
drop policy if exists reward_options_signed_in_read on public.reward_options;
create policy reward_options_signed_in_read on public.reward_options
  for select to authenticated using (is_active);
revoke select on public.reward_options from anon;

commit;

-- Check after applying (both should be empty):
--   select tablename, policyname from pg_policies
--    where schemaname = 'public' and roles::text ~ '(anon|public)' and cmd = 'SELECT'
--      and tablename in ('cashback_offers','point_offers','gift_card_offers','point_bonus_offers',
--        'student_offers','curated_strategies','booster_events','hot_deals','cashback_rates',
--        'offers','promotions','rate_history','reward_options');
--   select table_name from information_schema.role_table_grants
--    where table_schema = 'public' and grantee = 'anon' and privilege_type = 'SELECT'
--      and table_name in (same list);
