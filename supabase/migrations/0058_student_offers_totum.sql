-- 0058 — TOTUM in public.student_offers (owner, 11/12/2026: TOTUM's
-- student discounts next to Student Beans and UNiDAYS).
--
-- The new robot (snapgain-scraper scrapers/totum.js) reads TOTUM through
-- the robot Chrome on the Mac, logged in with the owner's student account,
-- and writes one row per store with platform 'totum', like the other two:
-- the offer's percentage or £ amount, title, channel and end date. No link
-- and no code, as decided on 17/11/2026. The site shows these only to
-- users with "I'm a student" (user_profiles.is_student).
--
-- Until now the platform check allowed only 'studentbeans' and 'unidays':
-- a TOTUM row would fail it.
--
-- Rollback (only after deleting the TOTUM rows):
--   delete from public.student_offers where platform = 'totum';
--   alter table public.student_offers
--     drop constraint if exists student_offers_platform_check,
--     add constraint student_offers_platform_check
--       check (platform in ('studentbeans', 'unidays'));

begin;

alter table public.student_offers
  drop constraint if exists student_offers_platform_check,
  add constraint student_offers_platform_check
    check (platform in ('studentbeans', 'unidays', 'totum'));

comment on table public.student_offers is
  'Student discount per store and platform (Student Beans, UNiDAYS, TOTUM), from the daily robots. Shown only to users with user_profiles.is_student. No links or codes.';

commit;
