-- 0054_trial_emails.sql
--
-- Trial codes (owner, 04/12/2026): a link like /pricing?code=SNAPTESTE
-- starts a Monthly subscription with free days (create-checkout-session).
-- stripe-webhook sends two more emails for those, logged once each in
-- subscription_email_log (0037):
--   kind 'trial_start'    -> ref = Stripe subscription id
--   kind 'trial_reminder' -> ref = Stripe subscription id
--                            (Stripe's trial_will_end, 3 days before)

alter table public.subscription_email_log
  drop constraint if exists subscription_email_log_kind_check;

alter table public.subscription_email_log
  add constraint subscription_email_log_kind_check
  check (kind in ('premium_welcome', 'cancellation', 'trial_start', 'trial_reminder'));
