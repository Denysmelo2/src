-- 0066 — the daily email reaches everyone, and says more (handover
-- docs/HANDOVER_CLAUDE_CODE_2026-12-17b-email-conteudo-geral.md; owner's
-- rules of 17/12/2026, 11:01).
--
-- The handover calls this migration "0062"; 0062 to 0065 were taken by
-- other work in the meantime, so it is 0066.
--
-- 1. daily_email_enabled: the one switch that says whether a person gets
--    the email. Copied from today's state (favourites or student on). The
--    other two switches only say which sections it has. "Turn off all
--    emails", the one-click header and Settings' "Off" write it.
-- 2. daily_email_scope: 'all' (default: the general email, with the
--    person's favourites on top) or 'favourites' (only their favourite
--    stores; the general email when they have none).
-- 3. list_daily_email_recipients(): LEFT JOIN, so an account with no
--    preference row (the sign-up trigger failed, or never ran) counts as
--    ON. Only an explicit "off" leaves someone out: daily_email_enabled =
--    false, or a sign-up that unticked the box (daily_email = 'false').
--    New columns: scope, has_prefs and signed_up_at (for the tip of the
--    day).
-- 4. The sign-up trigger now always writes a row: on by default, off when
--    the sign-up unticked the box. Column defaults follow (favourites and
--    boost switches default to true), so a row made later by an upsert
--    (Settings, email-unsubscribe, the digest) never switches a section
--    off by accident.
-- 5. email_tips: the "Getting started tip" of each day, in order, counted
--    from the day the account was made; after the last one it starts
--    again. Read by the daily-boost-digest function only.
--
-- Rollback:
--   restore handle_new_user_email_prefs() and list_daily_email_recipients()
--   from 0061;
--   alter table public.user_notification_prefs drop column if exists daily_email_enabled,
--     drop column if exists daily_email_scope;
--   alter table public.user_notification_prefs alter column favourites_email_enabled set default false,
--     alter column boost_email_enabled set default false;
--   drop table if exists public.email_tips;

begin;

-- 1 and 2. The switch and the scope -------------------------------------------
alter table public.user_notification_prefs
  add column if not exists daily_email_enabled boolean,
  add column if not exists daily_email_scope text not null default 'all';

update public.user_notification_prefs
   set daily_email_enabled = (favourites_email_enabled or student_email_enabled)
 where daily_email_enabled is null;

alter table public.user_notification_prefs
  alter column daily_email_enabled set default true,
  alter column daily_email_enabled set not null;

alter table public.user_notification_prefs
  drop constraint if exists user_notification_prefs_daily_email_scope_check;
alter table public.user_notification_prefs
  add constraint user_notification_prefs_daily_email_scope_check
  check (daily_email_scope in ('all', 'favourites'));

alter table public.user_notification_prefs
  alter column favourites_email_enabled set default true,
  alter column boost_email_enabled set default true;

comment on column public.user_notification_prefs.daily_email_enabled is
  'The daily email on or off (0066). The only switch the recipient list reads; favourites_email_enabled and student_email_enabled say which sections it has.';
comment on column public.user_notification_prefs.daily_email_scope is
  'all: the general email, favourites on top. favourites: only the favourite stores (the general email when there are none). 0066.';

-- 4. The sign-up trigger: always a row ----------------------------------------
create or replace function public.handle_new_user_email_prefs()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
  declined boolean;
  student boolean;
BEGIN
  declined := COALESCE(new.raw_user_meta_data->>'daily_email', '') = 'false';
  student := COALESCE(new.raw_user_meta_data->>'is_student', '') = 'true';
  INSERT INTO public.user_notification_prefs
    (user_id, daily_email_enabled, favourites_email_enabled, boost_email_enabled, student_email_enabled)
  VALUES (new.id, NOT declined, NOT declined, NOT declined, student AND NOT declined)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN new;
EXCEPTION
  -- An email preference must never stop an account from being created.
  -- Without a row the account still gets the email (list below).
  WHEN others THEN
    RETURN new;
END;
$function$;

revoke all on function public.handle_new_user_email_prefs() from public, anon, authenticated;

-- 3. Everyone, unless they said no ---------------------------------------------
drop function if exists public.list_daily_email_recipients();
create function public.list_daily_email_recipients()
returns table (
  user_id uuid,
  email text,
  name text,
  last_sent timestamptz,
  favourites_on boolean,
  student_on boolean,
  is_student boolean,
  can_see_pro boolean,
  scope text,
  has_prefs boolean,
  signed_up_at timestamptz
)
language sql
stable
security definer
set search_path to 'public', 'auth'
as $function$
  select u.id,
         u.email::text,
         coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
         p.daily_email_last_sent_at,
         coalesce(p.favourites_email_enabled, true),
         coalesce(p.student_email_enabled, coalesce(up.is_student, false)),
         coalesce(up.is_student, false),
         -- The same rule as useSubscription / can_read_pro() (0053).
         coalesce(
           up.subscription_status in ('active', 'trialing')
           or up.trial_end > now()
           or up.role = 'admin',
           false
         ),
         coalesce(p.daily_email_scope, 'all'),
         p.user_id is not null,
         u.created_at
    from auth.users u
    left join public.user_notification_prefs p on p.user_id = u.id
    left join public.user_profiles up on up.user_id = u.id
   where u.email is not null
     and u.email_confirmed_at is not null
     and case
           when p.user_id is not null then p.daily_email_enabled
           else coalesce(u.raw_user_meta_data->>'daily_email', '') <> 'false'
         end
$function$;

revoke all on function public.list_daily_email_recipients() from public, anon, authenticated;
grant execute on function public.list_daily_email_recipients() to service_role;

-- 5. Tips ----------------------------------------------------------------------
create table if not exists public.email_tips (
  day int primary key check (day >= 1),
  title text not null,
  body text not null,
  link text
);

comment on table public.email_tips is
  'The daily email''s "Getting started tip" (0066): day 1 on the day the account is made, then one a day; after the last, back to day 1. link is a path on the site.';

alter table public.email_tips enable row level security;
revoke all on public.email_tips from anon, authenticated;
grant select on public.email_tips to service_role;

-- The first batch (owner reviews it in the PR). Product rules kept: a gift
-- card never stacks with NX Rewards, Quidco, Rakuten, Picodi or the Avios
-- eStore; no One4all.
insert into public.email_tips (day, title, body, link) values
  (1, 'Start with a store you already use',
   'Search the shop you buy from most. SnapGain shows today''s best route for it: the platform, the rate and what to do, step by step. Same shopping, money back.',
   '/search'),
  (2, 'Join the free platforms',
   'Each route uses a free app or site: Quidco, Rakuten, NX Rewards, JamDoughnut, EverUp and the Avios eStore. The platform guide says what each one does and how it pays you. Joining takes a few minutes each.',
   '/learn/platforms'),
  (3, 'Add your cards and apps to your wallet',
   'Tell SnapGain which cards and platforms you have. Then it shows the routes you can use today, and the card that earns the most on top.',
   '/wallet'),
  (4, 'Your first cashback: make it track',
   'Start on the platform: click through to the store, accept the store''s cookies and pay in the same visit. Don''t open another cashback or voucher site in between, or the visit is credited to them.',
   '/learn/platforms'),
  (5, 'Pending, then confirmed',
   'Cashback shows as pending a few days after you buy, and is confirmed once the store''s return period is over, often weeks later. A returned order loses its cashback. That''s normal: keep going.',
   '/learn/platforms'),
  (6, 'What a boost is',
   'A boost is a store''s rate going up for a few days, sometimes to double. SnapGain checks every day and lists them in this email and on Hot deals. Planning a big buy? Wait for a boost.',
   '/hot-deals'),
  (7, 'Gift cards: money off before you pay',
   'JamDoughnut and EverUp sell store gift cards at a discount. Buy one for what you''re about to spend and pay with it: the discount is yours at once, with nothing to track.',
   '/deals/gift-cards'),
  (8, 'Gift card or cashback, not both',
   'Stores don''t pay cashback on an order paid by gift card, so a gift card never goes with Quidco, Rakuten, NX Rewards, Picodi or the Avios eStore. What it does go with: the points of the card you buy it with. SnapGain''s routes already follow this.',
   '/compare'),
  (9, 'NX Rewards: at least 10%',
   'At NX Rewards partner stores you get at least 10% back when you go through NX and pay by card. SnapGain marks the stores where NX pays more than the other routes.',
   '/search'),
  (10, 'The card that pays you too',
   'Every route ends with a payment. Pay with a card that earns points or cashback and that comes on top of the route. Pay it off in full every month: interest wipes out any reward.',
   '/cards'),
  (11, 'Barclaycard Avios: 1 Avios per £1',
   'A Mastercard that earns 1 Avios per £1 on everyday spending, so it works where Amex isn''t taken. Check the rate, the fee and the welcome offer on Barclaycard''s site before you apply.',
   '/playbook#barclaycard-avios'),
  (12, 'Avios: the points that become flights',
   'Avios are the points of British Airways Executive Club, which is free to join. They are also used by Iberia, Aer Lingus and others. Every Avios you earn with SnapGain routes goes into that one account.',
   '/miles'),
  (13, 'Collect Avios while you shop',
   'The Avios eStore pays Avios per £1 at hundreds of stores, with bonuses on some orders. SnapGain compares it with cashback every day, so you see which is worth more for each shop.',
   '/compare'),
  (14, 'Pool Avios with your household',
   'With a British Airways Household Account, people who live at the same address can put their Avios together. Small balances add up to a flight much sooner.',
   '/miles'),
  (15, 'Reward Flight Saver',
   'With Reward Flight Saver, a British Airways reward flight costs Avios plus a fixed charge for taxes and fees, instead of the full cash taxes. Check the current conditions and prices on ba.com before you book.',
   '/miles'),
  (16, 'Off-peak dates cost fewer Avios',
   'British Airways prices reward flights by date: off-peak days need fewer Avios than school holidays. If your dates can move, look at the off-peak calendar first.',
   '/miles'),
  (17, 'The mistakes that lose cashback',
   'An ad blocker, a voucher code the platform doesn''t list, switching from phone to laptop, or paying in the store''s app when you started on the website: each can stop the cashback tracking. Same device, same visit, codes from the platform only.',
   '/learn/platforms'),
  (18, 'Missing cashback? Claim it',
   'If a purchase doesn''t show up after a few days, send a missing-cashback claim on the platform with your order number and receipt. Each platform has a deadline, so don''t leave it for months.',
   '/learn/platforms'),
  (19, 'Never spend to earn',
   'Cashback, gift cards and Avios are a discount on what you were going to buy anyway. Check SnapGain before each purchase you already planned, and let the rewards build up to your next flight.',
   '/search')
on conflict (day) do update set title = excluded.title, body = excluded.body, link = excluded.link;

commit;
