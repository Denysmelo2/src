-- 0056 — student offers for every brand, not only the general discount
-- (owner, 11/12/2026: "the robot must read every UNiDAYS and Student Beans
-- shop, leaving none out"; handover
-- docs/HANDOVER_CLAUDE_CODE_2026-12-11-estudantes-todas-as-lojas.md).
--
-- Until now public.student_offers held only the general student discount
-- ("10% Student Discount": N% on the whole order; 0045). From now on the
-- robots (snapgain-scraper lib/studentOffer.js) write one row per brand
-- and platform whenever the brand has a live student offer:
--   * is_general true:  the general discount, as before; the only kind the
--                       site ever puts in a calculation;
--   * is_general false: the best other offer, shown as information only:
--                       a category or "up to" percentage ("20% off mains"),
--                       a £ amount ("£5 off over £40", discount_gbp), or no
--                       number at all ("Two Months Free Trial").
-- Each row also keeps the offer's line of conditions ("Sunday - Thursday"),
-- its text, its terms (plain text), how to redeem it and its end date
-- (only when under 2 years away; 2050 or 9999 mean "no end").
-- No link and no code, as decided on 17/11/2026.
--
-- The rows already there are general discounts: is_general defaults to
-- true. Reads by anon and authenticated (table grant, 0045) include the
-- new columns; the site shows them only to users with is_student.
--
-- Rollback (only after deleting the rows with discount_pct null):
--   alter table public.student_offers
--     drop constraint if exists student_offers_general_has_pct,
--     drop constraint if exists student_offers_gbp_positive,
--     drop column if exists is_general, drop column if exists discount_gbp,
--     drop column if exists conditions, drop column if exists description,
--     drop column if exists terms, drop column if exists how_to_redeem,
--     drop column if exists ends_at,
--     alter column discount_pct set not null;

begin;

alter table public.student_offers
  alter column discount_pct drop not null,
  add column if not exists is_general boolean not null default true,
  add column if not exists discount_gbp numeric,
  add column if not exists conditions text,
  add column if not exists description text,
  add column if not exists terms text,
  add column if not exists how_to_redeem text,
  add column if not exists ends_at timestamptz;

-- A general offer always has its percentage (it is what /compare uses).
alter table public.student_offers drop constraint if exists student_offers_general_has_pct;
alter table public.student_offers
  add constraint student_offers_general_has_pct check (not is_general or discount_pct is not null);

alter table public.student_offers drop constraint if exists student_offers_gbp_positive;
alter table public.student_offers
  add constraint student_offers_gbp_positive check (discount_gbp is null or discount_gbp > 0);

comment on column public.student_offers.discount_pct is
  'Percentage of the offer; null when it has none (a £ amount or a free trial). Used in calculations only when is_general.';
comment on column public.student_offers.is_general is
  'True when the percentage is the whole-order student discount (the only kind used in calculations). False: shown as information only (0056).';
comment on column public.student_offers.discount_gbp is
  'Fixed £ off ("£5 off over £40" → 5) when the offer has no percentage (0056).';
comment on column public.student_offers.conditions is
  'The offer''s line of conditions on the platform ("Sunday - Thursday") (0056).';
comment on column public.student_offers.description is
  'The offer''s text on the platform, without links (0056).';
comment on column public.student_offers.terms is
  'The offer''s terms, plain text, without links (0056).';
comment on column public.student_offers.how_to_redeem is
  'How to use it ("Show your Student Beans iD in store") (0056).';
comment on column public.student_offers.ends_at is
  'End of the offer, only when under 2 years away (0056).';

commit;
