-- 0055_first_charge_reminder.sql
--
-- Owner (04/12/2026): emails at every step for people who start with a
-- free period from a discount code (SNAPTESTE: first month free; VIP
-- codes). stripe-webhook now sends one reminder before the first real
-- payment, on Stripe's invoice.upcoming, logged once per subscription:
--   kind 'first_charge_reminder' -> ref = Stripe subscription id

alter table public.subscription_email_log
  drop constraint if exists subscription_email_log_kind_check;

alter table public.subscription_email_log
  add constraint subscription_email_log_kind_check
  check (kind in ('premium_welcome', 'cancellation', 'trial_start', 'trial_reminder', 'first_charge_reminder'));
