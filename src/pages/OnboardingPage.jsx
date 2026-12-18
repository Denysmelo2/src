import React, { useState, useMemo, useEffect } from 'react';
import { Helmet } from 'react-helmet';
import { useNavigate, Navigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  ArrowLeft,
  Check,
  X,
  Wallet,
  CreditCard,
  Store,
  Search,
  PiggyBank,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { StoreLogo } from '@/components/StoreLogo';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import { useEmailPrefs } from '@/hooks/useEmailPrefs';
import { onboardingEmailDefault, onboardingEmailPatch } from '@/lib/emailPrefs';
import { useUserWallet, useUserFavourites } from '@/hooks/useUserState';
import { usePlatforms, useMilesPrograms, useStoreSearch } from '@/hooks/useCatalog';
import { useBestRoute } from '@/hooks/useBestRoute';
import { pickFirstStore, savingSummary } from '@/lib/bestRoute';
import { trackEvent } from '@/lib/observability';

// Onboarding in 3 steps that ends on the first saving in £ (handover
// 17/12/2026, part C; docs/HANDOVER_CLAUDE_CODE_2026-12-17-email-todos-
// rota-sem-login-onboarding.md). Bárbara cut it to 1 step on 17/05; the
// owner asked for 3 steps again, now ending on the money:
//   1. Your cards: the card the user pays with goes inside every total
//      (lib/cardEarn.js), so it comes first;
//   2. Your stores: up to 5 favourites, "I'm a student" and the daily
//      email box (ticked, clear to untick: the way to say no that PECR
//      asks for, Google sign-ups included);
//   3. Your first saving: the best route of the first favourite for a
//      £50 purchase, with the cards of step 1 and the /compare engine
//      (lib/bestRoute.js), and a button to the full route.
// Every step can be skipped. GA4: onboarding_step_1..3 when a step shows,
// first_compare when "See the full route" opens /compare.

const EXAMPLE_GBP = 50;
const MAX_STORES = 5;
// Cards shown as one-tap buttons, when the catalogue has them; the rest
// are in the list below them.
const QUICK_CARDS = ['barclaycard-avios', 'amex-gold', 'AMEX_BA', 'monzo', 'revolut', 'chase-uk'];

// ─── MultiSelectDropdown ────────────────────────────────────────────
// Native <select> + chips above. Selecting an option from the dropdown
// adds it to the chips; clicking the X on a chip removes it. Cleaner
// than 20+ pill buttons when the master list is long.
function MultiSelectDropdown({ options, selected, onAdd, onRemove, placeholder }) {
  const selectedSet = new Set(selected.map((s) => s.id));
  const available = options.filter((o) => !selectedSet.has(o.id));

  return (
    <div className="space-y-2">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((item) => (
            <span
              key={item.id}
              className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-3 py-1 text-sm font-medium"
            >
              {item.name}
              <button
                type="button"
                onClick={() => onRemove(item.id)}
                aria-label={`Remove ${item.name}`}
                className="hover:bg-primary/20 rounded-full p-0.5 -mr-1"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <select
        value=""
        onChange={(e) => {
          const id = e.target.value;
          if (id) onAdd(id);
        }}
        className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background hover:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/30"
      >
        <option value="">{placeholder}</option>
        {available.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function StepCards({ onNext, onSkip, displayName, trialDaysLeft }) {
  const wallet = useUserWallet();
  const { platforms: cardPlatforms } = usePlatforms({ type: 'card' });
  const { platforms: cashbackPlatforms } = usePlatforms({ type: 'cashback' });
  const { programs: milesPrograms } = useMilesPrograms();

  const [selectedCards, setSelectedCards] = useState([]);
  const [selectedCashback, setSelectedCashback] = useState([]);
  const [selectedMiles, setSelectedMiles] = useState([]);
  const [busy, setBusy] = useState(false);

  // Cards are saved by platform code (user_cards.card_provider), the key
  // lib/cardEarn.js reads to put the card's earnings in the total.
  const ownedCards = new Set((wallet.cards || []).map((c) => String(c.card_provider)));
  const ownedCashbackIds = new Set((wallet.cashbackPlatforms || []).map((c) => c.platform_id));
  const ownedMilesIds = new Set((wallet.milesPrograms || []).map((m) => m.miles_program_id));
  const cardOptions = (cardPlatforms || [])
    .filter((p) => p.code && !ownedCards.has(String(p.code)))
    .map((p) => ({ id: p.code, name: p.name }));
  const quickCards = QUICK_CARDS.map((code) => cardOptions.find((c) => c.id === code)).filter(Boolean);
  const cashbackOptions = (cashbackPlatforms || [])
    .filter((p) => !ownedCashbackIds.has(p.id))
    .map((p) => ({ id: p.id, name: p.name }));
  const milesOptions = (milesPrograms || [])
    .filter((p) => !ownedMilesIds.has(p.id))
    .map((p) => ({ id: p.id, name: p.name }));

  const addBy = (list, setter, options) => (id) => {
    const opt = options.find((o) => String(o.id) === String(id));
    if (opt && !list.find((s) => String(s.id) === String(opt.id))) {
      setter([...list, opt]);
    }
  };
  const removeBy = (list, setter) => (id) =>
    setter(list.filter((s) => String(s.id) !== String(id)));
  const toggleCard = (opt) =>
    selectedCards.some((c) => c.id === opt.id)
      ? removeBy(selectedCards, setSelectedCards)(opt.id)
      : addBy(selectedCards, setSelectedCards, cardOptions)(opt.id);

  const handleSave = async () => {
    setBusy(true);
    try {
      await Promise.allSettled([
        ...selectedCards.map((item) => wallet.addCard({ cardProvider: item.id, nickname: item.name })),
        ...selectedCashback.map((item) => wallet.addCashbackPlatform({ platformId: item.id })),
        ...selectedMiles.map((item) => wallet.addMilesProgram({ milesProgramId: item.id })),
      ]);
    } catch (err) {
      console.warn('[OnboardingPage] StepCards save error:', err);
    } finally {
      setBusy(false);
      onNext();
    }
  };

  const totalSelected = selectedCards.length + selectedCashback.length + selectedMiles.length;

  return (
    <Card>
      <CardHeader>
        <p className="text-sm text-muted-foreground">
          Welcome, <span className="font-medium text-foreground">{displayName}</span>.{' '}
          {trialDaysLeft > 0 ? `Your ${trialDaysLeft}-day free trial is live.` : 'Your account is ready.'}
        </p>
        <CardTitle className="flex items-center gap-2">
          <CreditCard className="w-5 h-5 text-primary" />
          Which cards do you pay with?
        </CardTitle>
        <CardDescription>
          The Avios, points or cashback your card earns go inside every total we show you. Add only
          the cards you already have, or skip.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {quickCards.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {quickCards.map((opt) => {
              const on = selectedCards.some((c) => c.id === opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleCard(opt)}
                  aria-pressed={on}
                  className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                    on ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:border-primary/50'
                  }`}
                >
                  {on && <Check className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />}
                  {opt.name}
                </button>
              );
            })}
          </div>
        )}
        <div className="space-y-2">
          <Label className="text-sm font-semibold flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-primary" /> Cards
          </Label>
          <MultiSelectDropdown
            options={cardOptions}
            selected={selectedCards}
            onAdd={addBy(selectedCards, setSelectedCards, cardOptions)}
            onRemove={removeBy(selectedCards, setSelectedCards)}
            placeholder="Add another card…"
          />
        </div>

        <details className="rounded-md border px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium">
            Already use a cashback site or a loyalty programme? (optional)
          </summary>
          <div className="space-y-4 pt-3">
            <div className="space-y-2">
              <Label className="text-sm font-semibold flex items-center gap-2">
                <Wallet className="w-4 h-4 text-primary" /> Cashback platforms
              </Label>
              <MultiSelectDropdown
                options={cashbackOptions}
                selected={selectedCashback}
                onAdd={addBy(selectedCashback, setSelectedCashback, cashbackOptions)}
                onRemove={removeBy(selectedCashback, setSelectedCashback)}
                placeholder="Add a cashback platform…"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-semibold flex items-center gap-2">
                <Wallet className="w-4 h-4 text-primary" /> Miles &amp; loyalty programmes
              </Label>
              <MultiSelectDropdown
                options={milesOptions}
                selected={selectedMiles}
                onAdd={addBy(selectedMiles, setSelectedMiles, milesOptions)}
                onRemove={removeBy(selectedMiles, setSelectedMiles)}
                placeholder="Add a miles or loyalty programme…"
              />
            </div>
          </div>
        </details>

        <div className="flex justify-between pt-1">
          <Button variant="ghost" onClick={onSkip} disabled={busy}>
            Skip
          </Button>
          <Button onClick={handleSave} disabled={busy || totalSelected === 0}>
            {totalSelected > 0 ? `Add ${totalSelected} & continue` : 'Continue'}
            <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function StepStores({ onNext, onBack, onSkip }) {
  const { user } = useAuth();
  const sub = useSubscription();
  const favourites = useUserFavourites();
  const emailPrefs = useEmailPrefs();
  const [query, setQuery] = useState('');
  // No query: the popular (featured) stores; with one: a name search.
  const { stores, loading } = useStoreSearch(query, { limit: 15 });
  const [chosen, setChosen] = useState([]);
  const [student, setStudent] = useState(sub.isStudent);
  const [dailyEmail, setDailyEmail] = useState(null); // set once the prefs load
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (dailyEmail === null && emailPrefs.prefs) {
      setDailyEmail(onboardingEmailDefault(emailPrefs.prefs, user?.user_metadata));
    }
  }, [emailPrefs.prefs, dailyEmail, user]);
  useEffect(() => {
    setStudent((s) => s || sub.isStudent);
  }, [sub.isStudent]);

  const isChosen = (id) => chosen.some((s) => s.id === id);
  const toggle = (store) =>
    setChosen((list) =>
      list.some((s) => s.id === store.id)
        ? list.filter((s) => s.id !== store.id)
        : list.length >= MAX_STORES
        ? list
        : [...list, store]
    );

  const handleSave = async () => {
    setBusy(true);
    try {
      for (const s of chosen) {
        if (!favourites.isFavourite(s.id)) await favourites.toggle(s.id);
      }
      // "I'm a student" (user_profiles.is_student, src 0045): written only
      // when it changes.
      if (user && student !== sub.isStudent) {
        await supabase.from('user_profiles').update({ is_student: student }).eq('user_id', user.id);
        await sub.refresh();
      }
      if (emailPrefs.prefs && dailyEmail !== null) {
        const patch = onboardingEmailPatch({ on: dailyEmail, prefs: emailPrefs.prefs, isStudent: student });
        if (patch) await emailPrefs.save(patch);
      }
    } catch (err) {
      console.warn('[OnboardingPage] StepStores save error:', err);
    } finally {
      setBusy(false);
      onNext(chosen);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Store className="w-5 h-5 text-primary" />
          Where do you shop?
        </CardTitle>
        <CardDescription>
          Pick up to {MAX_STORES} favourite stores. We&rsquo;ll show their best route first and tell you
          when they get a boost.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any store…"
            className="pl-9"
            aria-label="Search stores"
          />
        </div>

        {chosen.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {chosen.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-3 py-1 text-sm font-medium">
                {s.name}
                <button type="button" onClick={() => toggle(s)} aria-label={`Remove ${s.name}`} className="hover:bg-primary/20 rounded-full p-0.5 -mr-1">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 min-h-[6rem]">
          {loading && stores.length === 0 ? (
            <p className="col-span-full text-sm text-muted-foreground">Loading stores…</p>
          ) : stores.length === 0 ? (
            <p className="col-span-full text-sm text-muted-foreground">No store found. Try another name.</p>
          ) : (
            stores.map((s) => {
              const on = isChosen(s.id);
              const full = !on && chosen.length >= MAX_STORES;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggle(s)}
                  disabled={full}
                  aria-pressed={on}
                  className={`relative flex flex-col items-center gap-1 rounded-lg border p-2 text-xs transition-colors ${
                    on ? 'border-primary bg-primary/5' : 'hover:border-primary/50'
                  } ${full ? 'opacity-40 cursor-not-allowed' : ''}`}
                >
                  {on && (
                    <span className="absolute top-1 right-1 rounded-full bg-primary text-primary-foreground p-0.5">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                  <StoreLogo store={s} size="md" />
                  <span className="line-clamp-2 text-center leading-tight">{s.name}</span>
                </button>
              );
            })
          )}
        </div>
        {chosen.length >= MAX_STORES && (
          <p className="text-xs text-muted-foreground">That&rsquo;s {MAX_STORES}. You can add more later from any store page.</p>
        )}

        <label htmlFor="onboarding-student" className="flex items-start gap-2 text-sm cursor-pointer">
          <Checkbox id="onboarding-student" checked={student} onCheckedChange={(v) => setStudent(v === true)} className="mt-0.5" />
          <span>I&rsquo;m a student (see Student Beans, UNiDAYS and TOTUM discounts)</span>
        </label>
        <label htmlFor="onboarding-daily-email" className="flex items-start gap-2 text-sm cursor-pointer">
          <Checkbox
            id="onboarding-daily-email"
            checked={dailyEmail === true}
            disabled={dailyEmail === null}
            onCheckedChange={(v) => setDailyEmail(v === true)}
            className="mt-0.5"
          />
          <span>
            Send me a daily email with my favourite stores, today&rsquo;s boosts and top rates, and tips
            {student ? ', and my student discounts' : ''}. Untick this if you don&rsquo;t want it. You can
            also turn it off in one click from any email, or in Settings.
          </span>
        </label>

        <div className="flex justify-between pt-1">
          <Button variant="ghost" onClick={onBack} disabled={busy}>
            <ArrowLeft className="w-4 h-4 mr-2" /> Back
          </Button>
          <div className="flex gap-2">
            {chosen.length === 0 && (
              <Button variant="ghost" onClick={onSkip} disabled={busy}>
                Skip
              </Button>
            )}
            <Button onClick={handleSave} disabled={busy}>
              {chosen.length > 0 ? `Save ${chosen.length} & continue` : 'Continue'}
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/** Today's boosts (last 24 hours) with their active store attached, for
 *  the first-saving store when no favourite was picked. */
function useTodaysBoosts(enabled) {
  const [boosts, setBoosts] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    (async () => {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data } = await supabase
        .from('booster_events')
        .select('store_id, offer_table, new_rate')
        .in('event', ['entered_boost', 'rate_up'])
        .not('platform', 'in', '(topcashback,topcashback-giftcards)') // retired
        .gte('detected_at', since)
        .order('new_rate', { ascending: false, nullsFirst: false })
        .limit(50);
      const ids = [...new Set((data || []).map((b) => b.store_id).filter(Boolean))];
      let stores = [];
      if (ids.length) {
        const res = await supabase
          .from('stores')
          .select('id, slug, name, category, logo_url, domain, in_nx_network, is_active')
          .in('id', ids);
        stores = (res.data || []).filter((s) => s.is_active !== false);
      }
      const byId = new Map(stores.map((s) => [s.id, s]));
      if (alive) setBoosts((data || []).map((b) => ({ ...b, store: byId.get(b.store_id) || null })));
    })().catch(() => alive && setBoosts([]));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return boosts;
}

function StepSaving({ chosenStores, onFinish, onBack }) {
  const picked = chosenStores && chosenStores.length > 0;
  const boosts = useTodaysBoosts(!picked);
  const { stores: featured, loading: featuredLoading } = useStoreSearch('', { limit: 15 });
  const store = useMemo(
    () => (picked ? chosenStores[0] : boosts === null ? null : pickFirstStore({ boosts, featured })),
    [picked, chosenStores, boosts, featured]
  );
  const waitingForStore = !picked && (boosts === null || featuredLoading);
  const { best, loading } = useBestRoute(store, EXAMPLE_GBP);
  const saving = savingSummary(best, EXAMPLE_GBP);
  const busy = waitingForStore || loading;

  const seeRoute = () => {
    trackEvent('first_compare', { store: store?.slug || '', source: 'onboarding' });
    onFinish(`/compare?store=${encodeURIComponent(store.slug)}&amount=${EXAMPLE_GBP}`);
  };

  return (
    <Card className="bg-gradient-to-br from-light-pink/30 to-light-green/30 border-primary/30">
      <CardContent className="py-10 text-center space-y-5">
        <div className="w-14 h-14 rounded-full bg-primary text-primary-foreground mx-auto flex items-center justify-center">
          <PiggyBank className="w-7 h-7" />
        </div>
        {busy ? (
          <p className="text-muted-foreground">Finding your first saving…</p>
        ) : store && saving ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {picked ? 'Your first saving' : 'Today’s top boost'}: a £{EXAMPLE_GBP} purchase at {store.name}
            </p>
            <h2 className="text-2xl font-bold tracking-tight">
              You&rsquo;d get back <span className="gradient-text">{saving.display}</span> at {store.name}
            </h2>
            <p className="text-sm text-muted-foreground">
              Best route: <span className="font-medium text-foreground">{saving.title}</span>
              {saving.pct > 0 ? ` (${saving.pct}% of £${EXAMPLE_GBP})` : ''}
            </p>
            {saving.cardLine && <p className="text-xs text-muted-foreground">{saving.cardLine}</p>}
          </div>
        ) : (
          <div className="space-y-2">
            <h2 className="text-2xl font-bold tracking-tight">You&rsquo;re all set</h2>
            <p className="text-muted-foreground max-w-md mx-auto">
              {store
                ? `We don't have a route for ${store.name} today. Search any store to see its best route.`
                : 'Search any store to see its best route.'}
            </p>
          </div>
        )}
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          {store && saving && !busy && (
            <Button size="lg" onClick={seeRoute}>
              See the full route <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          )}
          <Button size="lg" variant={store && saving && !busy ? 'outline' : 'default'} onClick={() => onFinish('/home')}>
            Open the app
          </Button>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="w-4 h-4 mr-2" /> Back
        </Button>
      </CardContent>
    </Card>
  );
}

function OnboardingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const sub = useSubscription();
  const [step, setStep] = useState(0);
  const [chosenStores, setChosenStores] = useState([]);

  const displayName = useMemo(
    () =>
      user?.user_metadata?.name?.split(' ')[0] ||
      user?.email?.split('@')[0] ||
      'there',
    [user]
  );

  // GA4 funnel: one event per step shown (lib/observability.js trackEvent
  // sends nothing without analytics consent).
  useEffect(() => {
    trackEvent(`onboarding_step_${step + 1}`);
  }, [step]);

  // If profile already onboarded, skip the page entirely
  if (!sub.loading && sub.profile?.onboarding_done) {
    return <Navigate to="/home" replace />;
  }

  const finish = async (to = '/home') => {
    if (user) {
      try {
        // Upsert so we still flip the flag even if the profile row
        // wasn't pre-created by a trigger on signup.
        const { error: upsertErr } = await supabase
          .from('user_profiles')
          .upsert(
            { user_id: user.id, onboarding_done: true },
            { onConflict: 'user_id' }
          );
        if (upsertErr) {
          // Fall back to a plain update — older schemas may lack the
          // unique constraint that upsert needs.
          await supabase
            .from('user_profiles')
            .update({ onboarding_done: true })
            .eq('user_id', user.id);
        }
        // The next page checks onboarding_done: read it again first, so
        // /compare does not send the user back here.
        await sub.refresh();
      } catch (err) {
        console.warn('[OnboardingPage] finish() error:', err);
      }
    }
    navigate(to, { replace: true });
  };

  const stepNodes = [
    <StepCards
      key="cards"
      onNext={() => setStep(1)}
      onSkip={() => setStep(1)}
      displayName={displayName}
      trialDaysLeft={sub.trialDaysLeft}
    />,
    <StepStores
      key="stores"
      onNext={(stores) => {
        setChosenStores(stores || []);
        setStep(2);
      }}
      onSkip={() => {
        setChosenStores([]);
        setStep(2);
      }}
      onBack={() => setStep(0)}
    />,
    <StepSaving key="saving" chosenStores={chosenStores} onFinish={finish} onBack={() => setStep(1)} />,
  ];

  return (
    <>
      <Helmet>
        <title>Welcome to SnapGain</title>
      </Helmet>

      <div className="container mx-auto px-4 py-12 max-w-2xl">
        {/* Step indicator */}
        <div className="flex items-center justify-center gap-2 mb-2">
          {stepNodes.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i === step
                  ? 'w-8 bg-primary'
                  : i < step
                  ? 'w-4 bg-primary/40'
                  : 'w-4 bg-muted'
              }`}
            />
          ))}
        </div>
        <p className="text-center text-xs text-muted-foreground mb-6">
          Step {step + 1} of {stepNodes.length}
        </p>

        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.25 }}
          >
            {stepNodes[step]}
          </motion.div>
        </AnimatePresence>

        <div className="text-center mt-4">
          <button
            type="button"
            onClick={() => finish('/home')}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            Skip onboarding
          </button>
        </div>
      </div>
    </>
  );
}

export default OnboardingPage;
