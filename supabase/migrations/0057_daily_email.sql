-- 0057 — one daily email: every favourite store's offers, and student
-- discounts for students (owner, 11/12/2026, 13:17; handover
-- docs/HANDOVER_CLAUDE_CODE_2026-12-11c-email-diario.md).
--
-- Until now the only email was the boost digest (daily-boost-digest,
-- pg_cron 11:00): favourites that got a boost. From now on the same
-- function sends one email a day with two sections, each with its own
-- switch:
--   * favourites: today's best cashback and gift-card rate of every
--     favourite store, boosts of the last 24 hours first;
--   * students:   the student offer of each favourite, and the student
--     offers that are new or went up since the last email (max 10).
--
-- 1. user_notification_prefs gains favourites_email_enabled and
--    student_email_enabled (both opt-in, default false; PECR reg 22),
--    daily_email_last_sent_at, and daily_email_prompt_dismissed_at (the
--    site's "switch it on" notice, closed). Users who already switched the
--    boost email on agreed to email about their favourites: their
--    favourites_email_enabled becomes true. boost_email_enabled stays and
--    is still read until the change is complete.
-- 2. A new account gets its choice from the signup checkbox ("Send me a
--    daily email with offers from my favourite stores", ticked by default
--    and clear to untick: soft opt-in, owner's decision 11/12). The
--    checkbox travels as user metadata (daily_email), like is_student,
--    because there is no session before the email is confirmed. A
--    separate trigger writes the row, so handle_new_user() is unchanged,
--    and it never blocks a signup.
-- 3. student_offers remembers what changed, so the email can say what is
--    new: first_seen_at (set when a row is inserted, or comes back after
--    being switched off), previous_discount_pct and discount_changed_at
--    (set when discount_pct changes). Rows already there keep
--    first_seen_at null: the 11/12 batch (thousands of rows written at
--    once) is never "new"; only changes after this migration are.
-- 4. public.list_daily_email_recipients(): who gets the email today, with
--    the two switches, is_student and whether they can see Pro content
--    (the store pages are for subscribers, trials and admins; the email
--    shows nothing the site hides).
-- 5. boost_digest_log gains `kind` ('boost' before, 'daily' now).
--
-- Rollback:
--   drop function if exists public.list_daily_email_recipients();
--   drop trigger if exists on_auth_user_created_email_prefs on auth.users;
--   drop function if exists public.handle_new_user_email_prefs();
--   drop trigger if exists student_offers_track_changes on public.student_offers;
--   drop function if exists public.student_offers_track_changes();
--   alter table public.student_offers drop column if exists first_seen_at,
--     drop column if exists previous_discount_pct, drop column if exists discount_changed_at;
--   alter table public.user_notification_prefs drop column if exists favourites_email_enabled,
--     drop column if exists student_email_enabled, drop column if exists daily_email_last_sent_at,
--     drop column if exists daily_email_prompt_dismissed_at;
--   alter table public.boost_digest_log drop column if exists kind;

begin;

-- 1. Preferences ------------------------------------------------------------
alter table public.user_notification_prefs
  add column if not exists favourites_email_enabled boolean not null default false,
  add column if not exists student_email_enabled boolean not null default false,
  add column if not exists daily_email_last_sent_at timestamptz,
  add column if not exists daily_email_prompt_dismissed_at timestamptz;

update public.user_notification_prefs
   set favourites_email_enabled = true
 where boost_email_enabled is true
   and favourites_email_enabled is false;

comment on column public.user_notification_prefs.favourites_email_enabled is
  'Daily email with every favourite store''s offers (0057). Opt-in.';
comment on column public.user_notification_prefs.student_email_enabled is
  'Student discounts section of the daily email, for is_student users (0057). Opt-in.';

-- 2. Signup checkbox -> preferences -----------------------------------------
create or replace function public.handle_new_user_email_prefs()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
  wants boolean;
  student boolean;
BEGIN
  wants := COALESCE(new.raw_user_meta_data->>'daily_email', '') = 'true';
  student := COALESCE(new.raw_user_meta_data->>'is_student', '') = 'true';
  IF wants THEN
    INSERT INTO public.user_notification_prefs (user_id, favourites_email_enabled, boost_email_enabled, student_email_enabled)
    VALUES (new.id, true, true, student)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN new;
EXCEPTION
  -- An email preference must never stop an account from being created.
  WHEN others THEN
    RETURN new;
END;
$function$;

revoke all on function public.handle_new_user_email_prefs() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_email_prefs on auth.users;
create trigger on_auth_user_created_email_prefs
  after insert on auth.users
  for each row execute function public.handle_new_user_email_prefs();

-- 3. What changed on a student offer ------------------------------------------
alter table public.student_offers
  add column if not exists first_seen_at timestamptz,
  add column if not exists previous_discount_pct numeric,
  add column if not exists discount_changed_at timestamptz;

comment on column public.student_offers.first_seen_at is
  'When the row was inserted, or came back after being switched off (0057). Null for rows before 0057 (the 11/12 batch is never "new").';
comment on column public.student_offers.previous_discount_pct is
  'discount_pct before its last change (0057).';
comment on column public.student_offers.discount_changed_at is
  'When discount_pct last changed (0057).';

create or replace function public.student_offers_track_changes()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    new.first_seen_at := now();
    new.previous_discount_pct := null;
    new.discount_changed_at := null;
    RETURN new;
  END IF;
  -- Switched off, then back: new again.
  IF old.is_active IS FALSE AND new.is_active IS TRUE THEN
    new.first_seen_at := now();
  ELSE
    new.first_seen_at := old.first_seen_at;
  END IF;
  IF new.discount_pct IS DISTINCT FROM old.discount_pct THEN
    new.previous_discount_pct := old.discount_pct;
    new.discount_changed_at := now();
  ELSE
    new.previous_discount_pct := old.previous_discount_pct;
    new.discount_changed_at := old.discount_changed_at;
  END IF;
  RETURN new;
END;
$function$;

drop trigger if exists student_offers_track_changes on public.student_offers;
create trigger student_offers_track_changes
  before insert or update on public.student_offers
  for each row execute function public.student_offers_track_changes();

create index if not exists student_offers_news_idx
  on public.student_offers (greatest(first_seen_at, discount_changed_at)) where is_active;

-- 4. Recipients -------------------------------------------------------------
create or replace function public.list_daily_email_recipients()
returns table (
  user_id uuid,
  email text,
  name text,
  last_sent timestamptz,
  favourites_on boolean,
  student_on boolean,
  is_student boolean,
  can_see_pro boolean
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
         p.favourites_email_enabled,
         p.student_email_enabled,
         coalesce(up.is_student, false),
         -- The same rule as useSubscription / can_read_pro() (0053).
         coalesce(
           up.subscription_status in ('active', 'trialing')
           or up.trial_end > now()
           or up.role = 'admin',
           false
         )
    from auth.users u
    join public.user_notification_prefs p on p.user_id = u.id
    left join public.user_profiles up on up.user_id = u.id
   where u.email is not null
     and (p.favourites_email_enabled is true or p.student_email_enabled is true)
$function$;

revoke all on function public.list_daily_email_recipients() from public, anon, authenticated;
grant execute on function public.list_daily_email_recipients() to service_role;

-- 5. Log --------------------------------------------------------------------
alter table public.boost_digest_log
  add column if not exists kind text not null default 'boost';

commit;
