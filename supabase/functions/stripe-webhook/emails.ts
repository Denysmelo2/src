// Subscription emails sent by stripe-webhook, through Resend.
//
// Owner's request (23/10/2026): signing up sends the trial welcome
// (Supabase's confirm-signup template), but becoming Premium sent
// nothing, and neither did cancelling. Both also help with the DMCC Act
// subscription rules (clear terms after sign-up, easy cancellation).
//
//   * Welcome to Premium: the first time a profile turns active. Plan,
//     price, next payment, how to cancel, the 14-day right.
//   * Cancellation: once per subscription, when it is set to cancel or
//     ends. Says until when Premium lasts.
//
// Each email is claimed in public.subscription_email_log (0037) before
// it is sent, so Stripe's retries and its several events per change send
// it once. If Resend fails the claim is released, so a later event can
// try again, and the webhook still answers 200: an email never makes
// Stripe resend a payment event.
//
// Same sender as the daily email: RESEND_API_KEY and EMAIL_FROM.

import type Stripe from 'https://esm.sh/stripe@17.5.0?target=denonext';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') || 'SnapGain <noreply@snapgain.uk>';
const SITE_URL = 'https://snapgain.uk';
const FOOTER =
  'SnapGain is a trading name of Denys Ferreira Goncalves de Melo, 3 Union Way, ' +
  'Ambrose House, London NW10 6FH, United Kingdom.';

// The SnapGain logo goes on every customer email (owner, 04/12/2026).
// A small PNG flattened on white (public/email/), served by the site:
// email clients don't show SVG, and the app's logo files are 200-400 KB.
export const LOGO_URL = `${SITE_URL}/email/snapgain-logo-email.png`;
const LOGO_ROW = `<tr><td align="center" style="padding:26px 28px 6px 28px;background:#ffffff;">
<a href="${SITE_URL}" style="text-decoration:none;"><img src="${LOGO_URL}" width="170" alt="SnapGain" style="display:block;width:170px;max-width:60%;height:auto;border:0;"></a>
</td></tr>`;

type Kind = 'premium_welcome' | 'cancellation' | 'trial_start' | 'trial_reminder' | 'first_charge_reminder';

function longDate(ts: number | null | undefined): string | null {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return null;
  return new Date(ts * 1000).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/London',
  });
}

function pounds(pence: number | null | undefined): string | null {
  if (typeof pence !== 'number') return null;
  return pence % 100 === 0 ? `£${pence / 100}` : `£${(pence / 100).toFixed(2)}`;
}

// deno-lint-ignore no-explicit-any
const item = (sub: Stripe.Subscription) => (sub as any).items?.data?.[0];

function periodEndTs(sub: Stripe.Subscription): number | null {
  // deno-lint-ignore no-explicit-any
  const s = sub as any;
  const ts = typeof s.current_period_end === 'number' ? s.current_period_end : item(sub)?.current_period_end;
  return typeof ts === 'number' ? ts : null;
}

function layout(title: string, paragraphs: string[]) {
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#111827;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;">
${LOGO_ROW}
<tr><td style="padding:18px 28px 28px 28px;">
<h1 style="margin:0 0 16px 0;font-size:22px;">${title}</h1>
${paragraphs.map((p) => `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.5;">${p}</p>`).join('\n')}
<p style="margin:24px 0 0 0;font-size:12px;line-height:1.5;color:#6b7280;">Questions? Email <a href="mailto:support@snapgain.uk">support@snapgain.uk</a>.<br>${FOOTER}</p>
</td></tr></table></td></tr></table></body></html>`;
  const plain = (p: string) => p.replace(/<[^>]+>/g, '').replace(/&rarr;/g, '→').replace(/&amp;/g, '&');
  const text = [title, '', ...paragraphs.map(plain), '', 'Questions? Email support@snapgain.uk.', FOOTER].join('\n');
  return { html, text };
}

// freeFirstPeriod (owner, 04/12/2026): the first invoice was fully
// covered by a discount code (e.g. SNAPTESTE, first month free). The
// welcome then says the first period is free and when the first payment
// is, instead of thanking them for a payment they didn't make.
export function welcomeEmail(sub: Stripe.Subscription, freeFirstPeriod = false) {
  const price = item(sub)?.price;
  const yearly = price?.recurring?.interval === 'year';
  const per = yearly ? 'year' : 'month';
  const amount = pounds(price?.unit_amount) ?? (yearly ? '£60' : '£7.99');
  const next = longDate(periodEndTs(sub));
  const paragraphs = freeFirstPeriod
    ? [
        `Welcome to SnapGain Premium. Your discount code makes your first ${per} <strong>free</strong>, and you have full access from today.`,
        next
          ? `Your first payment of <strong>${amount}</strong> is on <strong>${next}</strong>, taken from the card you added. After that your <strong>${yearly ? 'Annual' : 'Monthly'}</strong> plan renews automatically at ${amount} a ${per} until you cancel.`
          : `When the free ${per} ends you pay ${amount} a ${per}, taken from the card you added, renewing automatically until you cancel.`,
        `Don\u2019t want to continue? Cancel online${next ? ` before ${next}` : ''} in <a href="${SITE_URL}/settings">Settings &rarr; Manage subscription</a> and you pay nothing. We\u2019ll email you a reminder before the first payment.`,
        `Start here: <a href="${SITE_URL}/home">open SnapGain</a>.`,
      ]
    : [
        `Thank you for subscribing. Your <strong>${yearly ? 'Annual' : 'Monthly'}</strong> plan costs <strong>${amount} a ${per}</strong> and renews automatically until you cancel.`,
        next ? `Your next payment of ${amount} is due on <strong>${next}</strong>.` : `You will be charged ${amount} at the start of each ${per}.`,
        `You can cancel online at any time in <a href="${SITE_URL}/settings">Settings &rarr; Manage subscription</a>. Premium then stays on until the end of the period you paid for.`,
        `You have a 14-day right to cancel. If you cancel within 14 days of today, we refund what you paid minus the days you used. See our <a href="${SITE_URL}/refund-policy">Refund Policy</a>.`,
        `Start here: <a href="${SITE_URL}/home">open SnapGain</a>.`,
      ];
  const { html, text } = layout('Welcome to SnapGain Premium', paragraphs);
  return { subject: 'Welcome to SnapGain Premium', html, text };
}

// Before the first real payment (owner, 04/12/2026): a subscription whose
// invoices so far were all free (a discount code like SNAPTESTE, or a VIP
// code) gets one reminder on Stripe's invoice.upcoming, with the date and
// amount of the first charge.
export function firstChargeReminderEmail(
  sub: Stripe.Subscription,
  amountPence: number | null,
  chargeTs: number | null
) {
  const price = item(sub)?.price;
  const yearly = price?.recurring?.interval === 'year';
  const per = yearly ? 'year' : 'month';
  const amount = pounds(amountPence) ?? pounds(price?.unit_amount) ?? (yearly ? '£60' : '£7.99');
  const when = longDate(chargeTs ?? periodEndTs(sub));
  const { html, text } = layout('Your free SnapGain period ends soon', [
    `Your free period ends ${when ? `on <strong>${when}</strong>` : 'soon'}. ${when ? 'On that day' : 'Then'} we take <strong>${amount}</strong> from the card you added, and your plan renews automatically at ${pounds(price?.unit_amount) ?? amount} a ${per} until you cancel.`,
    `Want to keep SnapGain Premium? You don\u2019t need to do anything.`,
    `Don\u2019t want to continue? Cancel online${when ? ` before ${when}` : ''} in <a href="${SITE_URL}/settings">Settings &rarr; Manage subscription</a> and you won\u2019t be charged.`,
  ]);
  return { subject: `Your free SnapGain period ends ${when ? `on ${when}` : 'soon'}`, html, text };
}

// VIP welcome (owner, 04/12/2026): a subscription that starts with a
// coupon whose metadata has welcome=vip (the free-months codes the owner
// gives to clients) gets this instead of welcomeEmail. welcomeEmail
// would say "next payment £7.99 on <period end>", which is wrong while
// the coupon makes those months free.
export type Vip = {
  /** Unix time the free period ends (Stripe's discount.end), if known. */
  end: number | null;
  /** Free months, from the coupon's duration_in_months. */
  months: number | null;
};

// Brand colours, taken from the logo: teal "Snap", purple "Gain".
const VIP_PURPLE = '#5b2db3'; // accent (logo purple)
const VIP_TEAL = '#167a99'; // logo teal
const VIP_INK = '#1b1446';

export function vipWelcomeEmail(sub: Stripe.Subscription, vip: Vip) {
  const price = item(sub)?.price;
  const amount = pounds(price?.unit_amount) ?? '£7.99';
  const months = vip.months ?? 3;
  // deno-lint-ignore no-explicit-any
  const start = (sub as any).start_date as number | undefined;
  let endTs = vip.end;
  if (endTs == null && typeof start === 'number') {
    const d = new Date(start * 1000);
    d.setUTCMonth(d.getUTCMonth() + months);
    endTs = Math.floor(d.getTime() / 1000);
  }
  const until = longDate(endTs);
  const monthsText = `${months} month${months === 1 ? '' : 's'}`;
  const subject = `Welcome to SnapGain: your VIP membership is live`;
  const preheader = until
    ? `${monthsText} of Premium, on us. Free until ${until}.`
    : `${monthsText} of Premium, on us.`;

  const perks = [
    'Live cashback rates for thousands of UK shops, compared across the main cashback and rewards sites, so you always pick the highest.',
    'Boosted and hot deals the moment they go live.',
    'Gift-card and stacking strategies that turn one purchase into two or three rewards.',
    'The full SnapGain guide, ready for you in your Library.',
  ];
  const terms = [
    `After your free period, Premium continues at ${amount} a month${until ? `, with the first payment on ${until}` : ''}, unless you cancel.`,
    `You can cancel online at any time in <a href="${SITE_URL}/settings" style="color:#6b7280;">Settings &rarr; Manage subscription</a>${until ? `; cancel before ${until} and you pay nothing` : ''}.`,
    `You also have a 14-day right to cancel. See our <a href="${SITE_URL}/refund-policy" style="color:#6b7280;">Refund Policy</a>.`,
  ];

  const html = `<!doctype html><html><head><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:24px 12px;background:#f2f0f7;font-family:Arial,Helvetica,sans-serif;color:#111827;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;">
${LOGO_ROW}
<tr><td align="center" style="padding:6px 28px 0 28px;">
  <span style="display:inline-block;background:${VIP_PURPLE};color:#ffffff;font-size:11px;letter-spacing:3px;font-weight:bold;padding:6px 14px;border-radius:999px;">VIP MEMBER</span>
</td></tr>
<tr><td style="padding:18px 28px 0 28px;"><div style="height:4px;line-height:4px;font-size:0;border-radius:4px;background:${VIP_TEAL};background-image:linear-gradient(90deg,${VIP_TEAL},${VIP_PURPLE});">&nbsp;</div></td></tr>
<tr><td style="padding:30px 28px 8px 28px;">
  <h1 style="margin:0 0 14px 0;font-size:26px;line-height:1.25;color:${VIP_INK};">Congratulations, you&rsquo;re a SnapGain member.</h1>
  <p style="margin:0 0 18px 0;font-size:16px;line-height:1.55;">You&rsquo;ve joined SnapGain with a VIP invitation, so your first <strong>${monthsText} of Premium are completely free</strong>. From today, every time you shop online you&rsquo;ll know exactly where to get the most money back.</p>
</td></tr>
<tr><td style="padding:0 28px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid ${VIP_PURPLE};border-radius:12px;background:#f5f1fc;">
  <tr><td style="padding:18px 20px;">
    <p style="margin:0 0 4px 0;font-size:12px;letter-spacing:2px;color:${VIP_TEAL};font-weight:bold;">YOUR VIP ACCESS</p>
    <p style="margin:0 0 4px 0;font-size:22px;font-weight:bold;color:${VIP_INK};">${until ? `Free until ${until}` : `${monthsText} free`}</p>
    <p style="margin:0;font-size:14px;color:#4b5563;">Nothing to pay until then.</p>
  </td></tr></table>
</td></tr>
<tr><td style="padding:24px 28px 4px 28px;">
  <p style="margin:0 0 10px 0;font-size:16px;font-weight:bold;color:${VIP_INK};">What&rsquo;s unlocked for you</p>
  ${perks.map((p) => `<p style="margin:0 0 10px 0;font-size:15px;line-height:1.5;"><span style="color:${VIP_PURPLE};font-weight:bold;">&#10003;</span>&nbsp; ${p}</p>`).join('\n  ')}
</td></tr>
<tr><td align="center" style="padding:18px 28px 6px 28px;">
  <a href="${SITE_URL}/home" style="display:inline-block;background:${VIP_PURPLE};color:#ffffff;text-decoration:none;font-weight:bold;font-size:16px;padding:14px 30px;border-radius:10px;">Start earning now</a>
</td></tr>
<tr><td style="padding:18px 28px 0 28px;">
  <p style="margin:0 0 18px 0;font-size:15px;line-height:1.55;"><strong>A quick tip:</strong> before your next online order, search the shop in SnapGain first. That one habit is where our members see the difference.</p>
  <p style="margin:0 0 22px 0;font-size:15px;line-height:1.55;">Welcome aboard,<br><strong>Denys</strong><br><span style="color:#6b7280;">Founder, SnapGain</span></p>
</td></tr>
<tr><td style="padding:16px 28px 26px 28px;border-top:1px solid #eee;">
  ${terms.map((t) => `<p style="margin:0 0 8px 0;font-size:12px;line-height:1.5;color:#6b7280;">${t}</p>`).join('\n  ')}
  <p style="margin:12px 0 0 0;font-size:12px;line-height:1.5;color:#6b7280;">Questions? Email <a href="mailto:support@snapgain.uk" style="color:#6b7280;">support@snapgain.uk</a>.<br>${FOOTER}</p>
</td></tr>
</table></td></tr></table></body></html>`;

  const plain = (p: string) =>
    p.replace(/<[^>]+>/g, '').replace(/&rarr;/g, '→').replace(/&rsquo;/g, '’').replace(/&amp;/g, '&');
  const text = [
    'SNAPGAIN · VIP MEMBER',
    '',
    'Congratulations, you’re a SnapGain member.',
    '',
    `You’ve joined SnapGain with a VIP invitation, so your first ${monthsText} of Premium are completely free.`,
    '',
    until ? `YOUR VIP ACCESS: Free until ${until}. Nothing to pay until then.` : `YOUR VIP ACCESS: ${monthsText} free.`,
    '',
    'What’s unlocked for you:',
    ...perks.map((p) => `- ${p}`),
    '',
    `Start earning now: ${SITE_URL}/home`,
    '',
    'A quick tip: before your next online order, search the shop in SnapGain first.',
    '',
    'Welcome aboard,',
    'Denys, Founder, SnapGain',
    '',
    ...terms.map(plain),
    '',
    'Questions? Email support@snapgain.uk.',
    FOOTER,
  ].join('\n');
  return { subject, html, text };
}

// Trial codes (owner, 04/12/2026; create-checkout-session): a Monthly
// subscription that starts with free days. trialStartEmail goes out when
// it starts (status trialing), trialReminderEmail on Stripe's
// trial_will_end, 3 days before the first payment.
function trialFacts(sub: Stripe.Subscription) {
  const price = item(sub)?.price;
  const yearly = price?.recurring?.interval === 'year';
  const amount = pounds(price?.unit_amount) ?? (yearly ? '£60' : '£7.99');
  // deno-lint-ignore no-explicit-any
  const s = sub as any;
  const end = longDate(typeof s.trial_end === 'number' ? s.trial_end : null);
  const days = Number(sub.metadata?.trial_days) || null;
  return { amount, yearly, end, days };
}

export function trialStartEmail(sub: Stripe.Subscription) {
  const { amount, yearly, end, days } = trialFacts(sub);
  const per = yearly ? 'year' : 'month';
  const { html, text } = layout('Your SnapGain free trial has started', [
    `Welcome to SnapGain Premium. Your ${days ? `${days}-day ` : ''}free trial has started${end ? ` and runs until <strong>${end}</strong>` : ''}. You have full access in the meantime.`,
    end
      ? `If you keep it, your subscription starts on ${end} and you pay <strong>${amount} a ${per}</strong>, taken from the card you added, renewing automatically until you cancel.`
      : `If you keep it, your subscription starts when the trial ends and you pay <strong>${amount} a ${per}</strong>, taken from the card you added, renewing automatically until you cancel.`,
    `Don’t want to continue? Cancel online before the trial ends in <a href="${SITE_URL}/settings">Settings &rarr; Manage subscription</a> and you pay nothing. We’ll email you a reminder before the trial ends.`,
    `Start here: <a href="${SITE_URL}/home">open SnapGain</a>.`,
  ]);
  return { subject: 'Your SnapGain free trial has started', html, text };
}

export function trialReminderEmail(sub: Stripe.Subscription) {
  const { amount, yearly, end } = trialFacts(sub);
  const per = yearly ? 'year' : 'month';
  const { html, text } = layout('Your SnapGain free trial ends soon', [
    `Your free trial ends on <strong>${end ?? 'soon'}</strong>. From then your SnapGain subscription costs <strong>${amount} a ${per}</strong>, taken from the card you added, and renews automatically until you cancel.`,
    `Want to keep it? You don’t need to do anything.`,
    `Don’t want to continue? Cancel online before ${end ?? 'the trial ends'} in <a href="${SITE_URL}/settings">Settings &rarr; Manage subscription</a> and you won’t be charged.`,
  ]);
  return { subject: `Your SnapGain free trial ends ${end ? `on ${end}` : 'soon'}`, html, text };
}

export function cancellationEmail(sub: Stripe.Subscription, endedNow: boolean) {
  // deno-lint-ignore no-explicit-any
  const s = sub as any;
  const until = longDate(s.cancel_at ?? periodEndTs(sub));
  const { html, text } = layout('Your SnapGain subscription is cancelled', [
    endedNow || !until
      ? 'Your SnapGain Premium subscription has ended. You will not be charged again.'
      : `Your subscription is cancelled. You keep Premium until <strong>${until}</strong> and will not be charged again.`,
    endedNow || !until
      ? `Changed your mind? You can subscribe again at any time from <a href="${SITE_URL}/pricing">Pricing</a>.`
      : `Changed your mind? You can undo the cancellation before ${until} in <a href="${SITE_URL}/settings">Settings &rarr; Manage subscription</a>.`,
    `If you cancelled within 14 days of subscribing, you can ask for a refund of the days you did not use: email <a href="mailto:support@snapgain.uk">support@snapgain.uk</a>. See our <a href="${SITE_URL}/refund-policy">Refund Policy</a>.`,
  ]);
  return { subject: 'Your SnapGain subscription is cancelled', html, text };
}

/** Send `kind` to this user once. Never throws: a failed email is logged
 *  and its claim released, and the webhook carries on. */
export async function sendOnce(
  // deno-lint-ignore no-explicit-any
  supabase: SupabaseClient<any>,
  userId: string,
  kind: Kind,
  ref: string,
  build: () => { subject: string; html: string; text: string }
) {
  try {
    const claim = await supabase
      .from('subscription_email_log')
      .insert({ user_id: userId, kind, ref })
      .select('id')
      .single();
    if (claim.error) {
      if (claim.error.code === '23505') return; // already sent
      throw claim.error;
    }
    const release = () => supabase.from('subscription_email_log').delete().eq('id', claim.data.id);

    const { data: profile } = await supabase
      .from('user_profiles')
      .select('email')
      .eq('user_id', userId)
      .maybeSingle();
    if (!RESEND_API_KEY || !profile?.email) {
      console.warn('[stripe-webhook] email', kind, 'not sent:', !RESEND_API_KEY ? 'no RESEND_API_KEY' : 'no email');
      await release();
      return;
    }

    const message = build();
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: EMAIL_FROM, to: profile.email, ...message }),
    });
    if (!res.ok) {
      console.error('[stripe-webhook] Resend', res.status, (await res.text()).slice(0, 300));
      await release();
      return;
    }
    const sent = await res.json().catch(() => ({}));
    await supabase.from('subscription_email_log').update({ resend_id: sent?.id ?? null }).eq('id', claim.data.id);
    console.log('[stripe-webhook] email', kind, 'sent for', userId);
  } catch (err) {
    console.error('[stripe-webhook] email', kind, 'failed:', err);
  }
}
