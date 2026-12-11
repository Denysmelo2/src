-- 0059 — TOTUM in the 03:00 member run (owner, 11/12/2026: "pode gravar e
-- depois já pode adicionar para o robô das 03:00").
--
-- pg_cron job `member-scrape-dispatch` starts snapgain-scraper's
-- scrape-member.yml at 03:00 Europe/London with its own list of robots
-- ("nx,quidco,quidco-giftcards,avios,rakuten"). The TOTUM robot
-- (scrapers/totum.js, src 0058) reads TOTUM through the same logged-in
-- Chrome on the Mac in about 4 minutes, so it goes last, after Rakuten.
--
-- Only the list changes: the rest of the job (hours, URL, Vault token)
-- stays exactly as it is in the database. If the list in the job is not
-- the expected one, nothing is changed and a notice says so.
--
-- Rollback:
--   select cron.alter_job(jobid, command := replace(command,
--     '"scrapers":"nx,quidco,quidco-giftcards,avios,rakuten,totum"',
--     '"scrapers":"nx,quidco,quidco-giftcards,avios,rakuten"'))
--     from cron.job where jobname = 'member-scrape-dispatch';

do $$
declare
  old_list constant text := '"scrapers":"nx,quidco,quidco-giftcards,avios,rakuten"';
  new_list constant text := '"scrapers":"nx,quidco,quidco-giftcards,avios,rakuten,totum"';
  j record;
begin
  select jobid, command into j from cron.job where jobname = 'member-scrape-dispatch';
  if j.jobid is null then
    raise notice 'member-scrape-dispatch not found: nothing changed.';
  elsif position(new_list in j.command) > 0 then
    raise notice 'member-scrape-dispatch already runs totum: nothing changed.';
  elsif position(old_list in j.command) = 0 then
    raise notice 'member-scrape-dispatch has another robot list: nothing changed, add totum by hand.';
  else
    perform cron.alter_job(j.jobid, command := replace(j.command, old_list, new_list));
    raise notice 'member-scrape-dispatch: totum added after rakuten.';
  end if;
end $$;
