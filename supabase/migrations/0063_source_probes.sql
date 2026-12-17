-- 0063: the result of each source's block test (handover 17/12/2026c).
--
-- EverUp has sat behind an AWS WAF challenge since 12/12/2026 and is off
-- the daily run (0060). On Sundays the 04:30 run asks for ONE EverUp page
-- (snapgain-scraper, EVERUP_PROBE=1) and records here what it got:
--   'open'    the page had the rate
--   'blocked' HTTP 202 or the WAF challenge
--   'unknown' anything else (an error, a changed page)
-- The Edge Function source-alert (12:00 UK) emails the owner when EverUp
-- says 'open' and stamps notified_at, so one 'open' result sends one
-- email. It does not switch EverUp back on: that needs the owner's yes.
--
-- Written and read with the service role only: RLS on, no policies, and
-- no grants to anon or authenticated.

create table if not exists public.source_probes (
  source       text primary key,
  status       text not null check (status in ('open', 'blocked', 'unknown')),
  http_status  integer,
  detail       text,
  checked_at   timestamptz not null default now(),
  notified_at  timestamptz
);

alter table public.source_probes enable row level security;

revoke all on table public.source_probes from public, anon, authenticated;
grant select, insert, update on table public.source_probes to service_role;

comment on table public.source_probes is
  'Last block test per source (EverUp weekly, handover 17/12/2026c). Service role only; source-alert emails on open.';

do $$
begin
  if has_table_privilege('anon', 'public.source_probes', 'select') then
    raise exception 'anon can read source_probes';
  end if;
  if has_table_privilege('authenticated', 'public.source_probes', 'select') then
    raise exception 'authenticated can read source_probes';
  end if;
end $$;
