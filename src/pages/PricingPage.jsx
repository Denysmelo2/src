import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, Sparkles, ExternalLink, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { SubscribeButton } from '@/components/SubscribeButton';
import { ManageBillingButton } from '@/components/ManageBillingButton';
import { useSubscription } from '@/hooks/useSubscription';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { toast } from '@/components/ui/use-toast';
import { MONTHLY, YEARLY, YEARLY_SAVING, TWELVE_MONTHLY } from '@/config/pricing';
import { trackEvent } from '@/lib/observability';

// A Stripe subscription that still exists and bills. Mirrors the server's
// check in create-checkout-session (which answers 409 already_subscribed).
const LIVE_STATUSES = ['active', 'trialing', 'past_due', 'unpaid'];

// Invitation trial code (owner, 04/12/2026): /pricing?code=SNAPTESTE.
// Kept in localStorage so it survives the signup round-trip. The server
// (create-checkout-session) decides whether it is valid and how many free
// days it gives; Stripe's page then shows the exact first payment date.
const TRIAL_CODE_KEY = 'trialCode';
function readTrialCode(searchParams) {
  const fromUrl = (searchParams.get('code') || '').trim().toUpperCase();
  if (/^[A-Z0-9-]{3,40}$/.test(fromUrl)) {
    try { localStorage.setItem(TRIAL_CODE_KEY, fromUrl); } catch { /* private mode */ }
    return fromUrl;
  }
  try {
    const saved = localStorage.getItem(TRIAL_CODE_KEY) || '';
    return /^[A-Z0-9-]{3,40}$/.test(saved) ? saved : '';
  } catch {
    return '';
  }
}

const PlanCard = ({ title, price, period, description, features, bestValue, plan, currentPlan, isActive, hasSubscription, accepted, onConsentMissing, trialCode }) => {
  const isCurrent = isActive && currentPlan === plan;
  return (
    <div
      className={`rounded-xl p-8 border-2 ${
        bestValue ? 'border-primary shadow-2xl' : 'border-border'
      } relative card-hover bg-card`}
    >
      {bestValue && (
        <div className="absolute -top-4 left-1/2 transform -translate-x-1/2 bg-primary text-primary-foreground px-4 py-1 rounded-full text-sm font-semibold">
          Best value
        </div>
      )}
      <h3 className="text-2xl font-bold mb-2">{title}</h3>
      <p className="text-muted-foreground mb-6">{description}</p>
      <div className="mb-6">
        <span className="text-4xl font-bold">{price}</span>
        {period && (
          <span className="text-base text-muted-foreground ml-1">{period}</span>
        )}
      </div>

      <ul className="space-y-3 text-left mb-8">
        {features.map((feature, i) => (
          <li key={i} className="flex items-start">
            <Check className="w-5 h-5 mr-3 text-green-500 mt-0.5 shrink-0" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>

      {isCurrent ? (
        <Button disabled className="w-full text-lg h-12">
          <Check className="w-5 h-5 mr-2" />
          Current plan
        </Button>
      ) : hasSubscription ? (
        // Already subscribed: plan changes happen in the Stripe portal so
        // the existing subscription is updated, not duplicated.
        <ManageBillingButton
          className={`w-full text-lg h-12 ${
            bestValue
              ? 'bg-primary text-primary-foreground'
              : 'bg-secondary text-secondary-foreground'
          }`}
        >
          Switch to this plan
        </ManageBillingButton>
      ) : (
        <SubscribeButton
          plan={plan}
          accepted={accepted}
          onConsentMissing={onConsentMissing}
          trialCode={trialCode}
          className={`w-full text-lg h-12 ${
            bestValue
              ? 'bg-primary text-primary-foreground'
              : 'bg-secondary text-secondary-foreground'
          }`}
        >
          {trialCode ? 'Start free trial' : 'Start subscription'}
        </SubscribeButton>
      )}
    </div>
  );
};

function PricingPage() {
  const { user } = useAuth();
  const { profile, status, isPremium, inTrial, isActive, plan, trialDaysLeft, periodDaysLeft, periodEndsAt, willEnd, endsAt, endsDaysLeft } = useSubscription();
  const [searchParams, setSearchParams] = useSearchParams();
  const autoFiredRef = useRef(false);
  const hasSubscription = !!profile?.stripe_subscription_id && LIVE_STATUSES.includes(status);
  const [trialCode] = useState(() => readTrialCode(searchParams));
  const showTrial = !!trialCode && !hasSubscription;
  // Used or no longer needed: forget it so it doesn't follow them around.
  useEffect(() => {
    if (hasSubscription) {
      try { localStorage.removeItem(TRIAL_CODE_KEY); } catch { /* private mode */ }
    }
  }, [hasSubscription]);

  // Express request to start now + proportional-refund acknowledgement
  // (Consumer Contracts Regulations 2013). Required before checkout.
  const [accepted, setAccepted] = useState(false);
  const [highlightConsent, setHighlightConsent] = useState(false);
  const consentRef = useRef(null);
  const showConsent = useCallback(() => {
    setHighlightConsent(true);
    consentRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  // A click on "Start your free trial" in a free rate-alert email (src 0068).
  const fromRateAlert = searchParams.get('from') === 'rate_alert';
  useEffect(() => {
    if (fromRateAlert) trackEvent('rate_alert_email_click', { version: 'free' });
  }, [fromRateAlert]);

  // Banner state: "subscribe=required" comes from ProtectedRoute when a
  // non-premium user tries to access a gated route.
  const subscribeRequired = searchParams.get('subscribe') === 'required';

  // Return from signup: AuthCallbackPage redirects here with
  // ?action=checkout&plan=xxx after the OAuth round-trip. We no longer
  // open Stripe Checkout automatically: the consent box has to be ticked
  // on this page first, so point the user at it instead.
  useEffect(() => {
    if (autoFiredRef.current) return;
    if (!user) return;
    const action = searchParams.get('action');
    if (action !== 'checkout') return;
    autoFiredRef.current = true;

    const targetPlan = searchParams.get('plan') === 'yearly' ? 'Annual' : 'Monthly';

    // Clear the query string so a page reload doesn't re-fire.
    const next = new URLSearchParams(searchParams);
    next.delete('action');
    next.delete('plan');
    setSearchParams(next, { replace: true });

    toast({
      title: "You're signed in",
      description: `To subscribe, tick the confirmation box below, then press Start subscription on the ${targetPlan} plan.`,
    });
    showConsent();
  }, [user, searchParams, setSearchParams, showConsent]);

  const plans = {
    monthly: {
      title: 'Monthly',
      price: MONTHLY,
      period: '/ month',
      plan: 'monthly',
      description: `${MONTHLY} every month until you cancel. Cancel online anytime.`,
      features: [
        'Unlimited comparisons',
        'Regular rate updates, each dated',
        'Personalised wallet routing',
        'Stack strategies (gift card + cashback + points)',
        '9 strategy guides (beginner to advanced)',
        'Alerts for stores you follow',
      ],
      bestValue: false,
    },
    yearly: {
      title: 'Annual',
      price: YEARLY,
      period: '/ year',
      plan: 'yearly',
      description: `${YEARLY} every year until you cancel. ${YEARLY_SAVING} less than 12 monthly payments.`,
      features: [
        'Everything in Monthly',
        `Pay once a year: ${YEARLY} instead of ${TWELVE_MONTHLY}`,
        'Priority support',
        'Early access to new features',
        'Household miles account setup guide',
      ],
      bestValue: true,
    },
  };

  return (
    <>
      <Helmet>
        <title>Pricing — SnapGain</title>
      </Helmet>
      <div className="container mx-auto px-4 py-16">
        {/* Subscribe-required banner — shown when ProtectedRoute bounced
            a non-premium user here from a gated route. */}
        {subscribeRequired && !isPremium && (
          <Card className="mb-8 max-w-3xl mx-auto bg-amber-50 border-amber-300">
            <CardContent className="py-4 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold text-amber-900">
                  Pick a plan to unlock SnapGain
                </p>
                <p className="text-sm text-amber-800 mt-1">
                  This part of SnapGain needs a subscription. Choose Monthly
                  or Annual below to get the comparison engine, the 9
                  strategy guides and the household miles account guide.
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        <div className="text-center mb-10 space-y-3">
          <h1 className="text-4xl md:text-5xl font-bold tracking-tight">
            Choose your <span className="gradient-text">perfect plan</span>
          </h1>
          <p className="text-xl text-muted-foreground max-w-3xl mx-auto">
            One plan unlocks everything. Renews automatically until you
            cancel; cancel online anytime.
          </p>
        </div>

        {/* Live status banner */}
        {isPremium && (
          <Card className="mb-8 max-w-3xl mx-auto bg-gradient-to-br from-light-pink/30 to-light-green/30 border-primary/30">
            <CardContent className="py-4 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-primary" />
                <div>
                  <p className="font-semibold">
                    {isActive
                      ? `Subscribed (${plan || 'monthly'})`
                      : `Trial: ${trialDaysLeft} day${trialDaysLeft === 1 ? '' : 's'} left`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {willEnd
                      ? `Cancelled: ends ${new Date(endsAt).toLocaleDateString('en-GB')}${
                          endsDaysLeft ? ` · ${endsDaysLeft} day${endsDaysLeft === 1 ? '' : 's'} left` : ''
                        }. It won't renew.`
                      : isActive && periodEndsAt
                      ? `Renews ${new Date(periodEndsAt).toLocaleDateString('en-GB')}${
                          periodDaysLeft ? ` · ${periodDaysLeft} days left` : ''
                        }`
                      : 'Free trial: no card needed, and it ends on its own.'}
                  </p>
                </div>
              </div>
              {willEnd ? (
                // The Stripe portal shows "Renew subscription" on a
                // subscription cancelled at period end.
                <ManageBillingButton size="sm">Reactivate</ManageBillingButton>
              ) : isActive && (
                <Button asChild variant="outline" size="sm">
                  <Link to="/settings">
                    Manage <ExternalLink className="w-3.5 h-3.5 ml-1.5" />
                  </Link>
                </Button>
              )}
            </CardContent>
          </Card>
        )}

        {showTrial && (
          <Card className="mb-8 max-w-3xl mx-auto border-primary/40 bg-primary/5">
            <CardContent className="py-4 flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-primary mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold">
                  Invitation code {trialCode}: free trial on the Monthly plan
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  Add your card to start. You pay nothing during the free days;
                  after that the Monthly plan costs {MONTHLY} a month until you
                  cancel. Cancel before the trial ends and you pay nothing. The
                  payment page shows the exact date of the first payment, and
                  we email you before it.
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        <div className="grid md:grid-cols-2 gap-8 max-w-4xl mx-auto">
          <PlanCard
            {...plans.monthly}
            currentPlan={plan}
            isActive={isActive}
            hasSubscription={hasSubscription}
            accepted={accepted}
            onConsentMissing={showConsent}
            trialCode={showTrial ? trialCode : ''}
          />
          <PlanCard
            {...plans.yearly}
            currentPlan={plan}
            isActive={isActive}
            hasSubscription={hasSubscription}
            accepted={accepted}
            onConsentMissing={showConsent}
          />
        </div>

        {!hasSubscription && (
          <div
            ref={consentRef}
            className={`max-w-4xl mx-auto mt-6 rounded-lg border p-4 flex items-start gap-3 transition-colors ${
              highlightConsent && !accepted
                ? 'border-primary ring-2 ring-primary/40 bg-primary/5'
                : 'border-border'
            }`}
          >
            <Checkbox
              id="subscription-consent"
              checked={accepted}
              onCheckedChange={(v) => {
                setAccepted(v === true);
                if (v === true) setHighlightConsent(false);
              }}
              className="mt-0.5"
            />
            <label htmlFor="subscription-consent" className="text-sm leading-relaxed cursor-pointer">
              {showTrial && (
                <>
                  With code {trialCode} (Monthly plan): I want my free trial to
                  start now. When it ends, my subscription starts at {MONTHLY} a
                  month and renews automatically until I cancel; if I cancel
                  before the trial ends I pay nothing.{' '}
                </>
              )}
              {!showTrial && 'I want my subscription to start now. '}I understand that if I
              cancel within 14 days I'll get a refund minus the part of the
              service I've already used (see the{' '}
              <Link to="/refund-policy" className="underline hover:text-primary">
                Refund Policy
              </Link>
              ). I agree to the{' '}
              <Link to="/terms-of-service" className="underline hover:text-primary">
                Terms of Service
              </Link>{' '}
              and have read the{' '}
              <Link to="/privacy-policy" className="underline hover:text-primary">
                Privacy Policy
              </Link>
              .
            </label>
          </div>
        )}

        {/* Renewal / cancellation / trial notice (CCR 2013 reg 13 and
            Sch 2 pre-contract information; CPUTR / DMCC Act 2024 on
            clear pricing). Copy only; must stay consistent with the
            consent checkbox above (proportional refund within 14 days). */}
        <div className="mt-10 max-w-3xl mx-auto rounded-xl border bg-muted/30 p-5 md:p-6 text-sm text-muted-foreground space-y-3">
          <h2 className="text-base font-semibold text-foreground">
            Before you subscribe
          </h2>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong className="text-foreground">Price:</strong> {MONTHLY} per
              month (Monthly) or {YEARLY} per year (Annual), paid in advance. These
              are the final prices: SnapGain is not VAT-registered, so no VAT
              or other charges are added.
            </li>
            <li>
              <strong className="text-foreground">Automatic renewal:</strong>{' '}
              your plan renews automatically every month or every year at the
              price above, and the payment is taken from your card, until you
              cancel. We will email you at least 30 days before any price
              change.
            </li>
            <li>
              <strong className="text-foreground">How to cancel:</strong>{' '}
              online at any time in Settings &rarr; Manage subscription (or
              email support@snapgain.uk). You keep access until the end of the
              period you have paid for.
            </li>
            <li>
              <strong className="text-foreground">14-day right to cancel:</strong>{' '}
              your subscription starts straight away at your request. If you
              cancel within 14 days you get a refund minus the part of the
              service you have already used (worked out by days). To ask for
              it, email support@snapgain.uk within the 14 days. After that,
              part-used periods aren&rsquo;t refunded except where the law
              requires.
            </li>
            <li>
              <strong className="text-foreground">Free trial:</strong> the
              7-day trial needs no card and doesn&rsquo;t turn into a paid plan
              automatically. You are only charged if you choose a plan here.
              {showTrial && (
                <>
                  {' '}The free trial from an invitation code is different: it
                  is on the Monthly plan, needs your card, and becomes a paid
                  plan at {MONTHLY} a month when the free days end, unless you
                  cancel before. We email you before the first payment.
                </>
              )}
            </li>
          </ul>
          <p>
            Full details:{' '}
            <Link to="/terms-of-service" className="text-primary underline">
              Terms of Service
            </Link>{' '}
            and{' '}
            <Link to="/refund-policy" className="text-primary underline">
              Refund Policy
            </Link>
            . Payments are processed securely by Stripe; SnapGain never sees
            or stores your full card details.
          </p>
        </div>
      </div>
    </>
  );
}

export default PricingPage;
