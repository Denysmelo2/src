-- 0060 — EverUp off the 04:30 daily run (handover 14/12/2026, owner's
-- decision).
--
-- Since 12/12/2026 EverUp puts its brand pages behind an AWS WAF
-- challenge: after about 6 requests every answer is HTTP 202 with
-- `x-amzn-waf-action: challenge`. The robot read 5 or 6 of 371 pages on
-- 12, 13 and 14/12 and stopped before writing. The owner will ask EverUp
-- for the data; the robot does not try to get past the challenge.
--
-- The Cowork already made this change in the database on 14/12/2026
-- (cron.alter_job with replace). This migration is for the record: it
-- makes the same change only if the old list is still there.
--
-- The 343 EverUp offers already in the database stay as they are (the
-- site shows their date and hides offers older than 30 days).
--
-- Rollback:
--   select cron.alter_job(jobid, command := replace(command,
--     '"scrapers":"jamdoughnut,studentbeans,unidays"',
--     '"scrapers":"jamdoughnut,everup,studentbeans,unidays"'))
--     from cron.job where jobname = 'daily-scrape-dispatch';

do $$
declare
  old_list constant text := '"scrapers":"jamdoughnut,everup,studentbeans,unidays"';
  new_list constant text := '"scrapers":"jamdoughnut,studentbeans,unidays"';
  j record;
begin
  select jobid, command into j from cron.job where jobname = 'daily-scrape-dispatch';
  if j.jobid is null then
    raise notice 'daily-scrape-dispatch not found: nothing changed.';
  elsif position(new_list in j.command) > 0 then
    raise notice 'daily-scrape-dispatch already runs without everup: nothing changed.';
  elsif position(old_list in j.command) = 0 then
    raise notice 'daily-scrape-dispatch has another robot list: nothing changed, take everup out by hand.';
  else
    perform cron.alter_job(j.jobid, command := replace(j.command, old_list, new_list));
    raise notice 'daily-scrape-dispatch: everup taken out.';
  end if;
end $$;
