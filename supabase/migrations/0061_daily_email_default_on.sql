-- 0061 — the daily email for everyone (owner, 17/12/2026; handover
-- docs/HANDOVER_CLAUDE_CODE_2026-12-17-email-todos-rota-sem-login-onboarding.md, part A).
--
-- The owner's decision: the daily email is on for every account, old and
-- new, with the switch-off link in every email (email-unsubscribe) and the
-- switch in Settings. The Cowork already wrote the preference rows of the
-- 10 confirmed accounts that had none (17/12). This migration does the
-- rest:
--
-- 1. handle_new_user_email_prefs() switches the email ON by default. It
--    stays off only when the signup says so (raw_user_meta_data
--    daily_email = 'false', the unticked signup checkbox). Accounts made
--    through Google (OAuth) carry no daily_email at all, so they get it
--    too: until now they had no row and never got an email. The student
--    section still follows is_student.
-- 2. list_daily_email_recipients() leaves out addresses that were never
--    confirmed. With the email on by default, a typo at signup would
--    otherwise get a daily email (the Cowork left those out on 17/12 too).
-- 3. boost_digest_log: the status check only allowed 'sent',
--    'skipped_no_events', 'failed' and 'dry_run', so every
--    'skipped_empty' and 'skipped_not_premium' row the function wrote
--    since 0057 was refused (none is in the table). The check now allows
--    them. A new `version` column says which email was sent:
--    'favourites' (subscriber, their stores), 'top' (subscriber, today's
--    top boosts) or 'free' (not a subscriber).
--
-- Rollback:
--   restore handle_new_user_email_prefs() and list_daily_email_recipients()
--   from 0057;
--   alter table public.boost_digest_log drop column if exists version;
--   alter table public.boost_digest_log drop constraint if exists boost_digest_log_status_check;
--   alter table public.boost_digest_log add constraint boost_digest_log_status_check
--     check (status in ('sent', 'skipped_no_events', 'failed', 'dry_run'));
--     (only once no row has another status)

begin;

-- 1. On by default ------------------------------------------------------------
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
  IF NOT declined THEN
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

-- 2. Confirmed addresses only ---------------------------------------------------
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
     and u.email_confirmed_at is not null
     and (p.favourites_email_enabled is true or p.student_email_enabled is true)
$function$;

revoke all on function public.list_daily_email_recipients() from public, anon, authenticated;
grant execute on function public.list_daily_email_recipients() to service_role;

-- 3. Log ----------------------------------------------------------------------
alter table public.boost_digest_log
  drop constraint if exists boost_digest_log_status_check;
alter table public.boost_digest_log
  add constraint boost_digest_log_status_check
  check (status in ('sent', 'skipped_no_events', 'skipped_empty', 'skipped_not_premium', 'failed', 'dry_run'));

alter table public.boost_digest_log
  add column if not exists version text;

comment on column public.boost_digest_log.version is
  'Which daily email (0061): favourites (subscriber, their stores), top (subscriber, today''s top boosts), free (not a subscriber). Null before 0061 and for skips.';

commit;
