/**
 * CuratedStrategyCard — renders a multi-step strategy from
 * public.curated_strategies. Each step shows its action button
 * (affiliate link, store locator, etc.) so the user can execute the
 * plan tap-by-tap without leaving the flow.
 *
 * Steps with `is_online === false` (in-store steps) get a different
 * treatment — the action button opens the retailer's homepage / store
 * locator so the user can find the closest branch themselves.
 *
 * Props:
 *   strategy      — row from `curated_strategies`
 *   defaultOpen?  — start expanded (default true for hero card, false for list)
 *   compact?      — denser layout for the StrategyPage alternative-routes list
 *   onOpenStep?   — callback (step, idx) when an action is opened (for analytics)
 *   locked?       — show a paywall overlay instead of action buttons
 *   onLockedClick? — handler for the upgrade CTA
 */
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ExternalLink,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Gift,
  Wallet,
  ShoppingBag,
  Store,
  Phone,
  Plane,
  Link as LinkIcon,
  RefreshCcw,
  Calendar,
  Home as HomeIcon,
  Edit3,
  Star,
  MapPin,
  Banknote,
  Car,
  Lock,
  Sparkles,
  Award,
} from 'lucide-react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { reviewedLabel } from '@/lib/dataFreshness';
import { curatedHeadline, liveStepKind, norm } from '@/lib/curatedReturn';
import { DataAge } from '@/components/DataAge';
import { LiveCompare } from '@/components/LiveCompare';
import { ReferralCode } from '@/components/ReferralCode';
import { getReferral, referralFor } from '@/lib/affiliateLinks';
import { usePlatformReferrals } from '@/hooks/usePlatformReferrals';
import { platformLabel } from '@/lib/platformNames';

const ICONS = {
  'gift-card': Gift,
  'credit-card': CreditCard,
  wallet: Wallet,
  'shopping-bag': ShoppingBag,
  store: Store,
  phone: Phone,
  plane: Plane,
  link: LinkIcon,
  refresh: RefreshCcw,
  calendar: Calendar,
  home: HomeIcon,
  edit: Edit3,
  star: Star,
  'map-pin': MapPin,
  banknote: Banknote,
  car: Car,
};

function stepIcon(name) {
  return ICONS[name] || ShoppingBag;
}

function DifficultyBadge({ level }) {
  const styles = {
    easy: 'bg-emerald-100 text-emerald-700',
    medium: 'bg-amber-100 text-amber-700',
    expert: 'bg-rose-100 text-rose-700',
  };
  return (
    <span
      className={cn(
        'text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full',
        styles[level] || styles.medium
      )}
    >
      {level}
    </span>
  );
}

function Step({ step, idx, onOpen, locked, live }) {
  const Icon = stepIcon(step.icon);
  const inStore = step.is_online === false;
  const isLive = Boolean(liveStepKind(step));
  // A live step opens the platform that pays most today, the one on its
  // badge, with that platform's code (24/11/2026: "Amazon via Currys" said
  // "+5.1% via EverUp" and opened JamDoughnut). Its offer's own link
  // first, then the platform's link (lib/affiliateLinks.js).
  const livePlatform = isLive && live ? live.platformCode : null;
  const switched = livePlatform && norm(livePlatform) !== norm(step.platform_slug || step.platform);
  const actionUrl = switched
    ? live.affiliateLink || getReferral(livePlatform).url || step.action_url
    : step.action_url;
  const actionLabel = switched ? `Open ${live.platform}` : step.action_label;
  const referralPlatform = livePlatform || step.platform;
  const hasAction = Boolean(actionUrl);
  const pctShown = isLive ? (live ? Math.round(live.value * 100) / 100 : null) : step.earn_pct;
  const viaShown = isLive ? (live ? live.platform : null) : step.platform ? platformLabel(step.platform) : null;

  const handleClick = () => {
    if (locked || !hasAction) return;
    onOpen?.(step, idx);
  };

  return (
    <li className="flex gap-3">
      {/* Numbered marker */}
      <div className="flex flex-col items-center shrink-0">
        <div className="w-7 h-7 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">
          {step.step ?? idx + 1}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-w-0 pb-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className="text-sm font-semibold leading-snug flex items-center gap-1.5">
              <Icon className="w-4 h-4 text-primary shrink-0" />
              <span>{step.title}</span>
            </h4>
            {step.detail && (
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                {step.detail}
              </p>
            )}

            {/* Earnings line. A live step (lib/curatedReturn.js) shows
                today's rate and platform, like the live box above, not
                the written earn_pct (handover 24/11/2026 b, task 2:
                Amazon via Currys said "+6.5% via JamDoughnut" while the
                box said 5.1% EverUp); with no rate today, no badge. */}
            {(pctShown != null || step.earn_points != null) && (
              <div className="flex flex-wrap gap-2 mt-1.5">
                {pctShown != null && (
                  <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                    +{pctShown}%
                  </span>
                )}
                {step.earn_points != null && (
                  <span className="text-xs font-semibold text-sky-700 bg-sky-50 dark:text-sky-300 dark:bg-sky-950 px-2 py-0.5 rounded">
                    +{step.earn_points.toLocaleString('en-GB')}{' '}
                    {step.earn_points_program?.split(' ').slice(-1)[0] || 'pts'}
                  </span>
                )}
                {viaShown && (
                  <span className="text-xs text-muted-foreground">
                    via {viaShown}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Action button */}
          {hasAction ? (
            locked ? (
              <Button size="sm" variant="outline" disabled className="shrink-0">
                <Lock className="w-3.5 h-3.5 mr-1" />
                Unlock
              </Button>
            ) : (
              <a
                href={actionUrl}
                target="_blank"
                rel="sponsored noopener noreferrer"
                onClick={handleClick}
                className="shrink-0"
              >
                <Button size="sm" variant={inStore ? 'outline' : 'default'}>
                  {inStore ? (
                    <MapPin className="w-3.5 h-3.5 mr-1" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5 mr-1" />
                  )}
                  {actionLabel || (inStore ? 'Find store' : 'Open')}
                </Button>
              </a>
            )
          ) : inStore ? (
            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-2 py-1 rounded bg-muted">
              In-store
            </span>
          ) : null}
        </div>
        {/* The platform's referral code under its "Open" (handover
            "testes reais", 24/11/2026, task 2). */}
        {hasAction && referralPlatform && !locked && (
          <ReferralCode referral={referralFor(referralPlatform, actionUrl)} className="mt-2" />
        )}
      </div>
    </li>
  );
}

export function CuratedStrategyCard({
  strategy,
  defaultOpen = true,
  compact = false,
  onOpenStep,
  locked = false,
  onLockedClick,
  amount,
  onAmountChange,
}) {
  const [open, setOpen] = useState(defaultOpen);
  // Re-render when the referral codes arrive (lib/affiliateLinks.js).
  usePlatformReferrals();

  if (!strategy) return null;
  const steps = Array.isArray(strategy.steps) ? strategy.steps : [];
  // Today's numbers (lib/curatedReturn.js, attached by the hooks). With
  // no `live` (an old caller), fall back to the written label, never to
  // the typed hero_return_pct (owner, 04/11/2026).
  const live = strategy.live || null;
  const headline = curatedHeadline(live);
  const liveMissing = live && live.missing.length > 0;
  // A "compare" card (live_compare) is the comparison of the routes,
  // not a route: no number of its own (handover 04/11/2026, task 5).
  const isCompare = !!strategy.live_compare;
  const heroLabel = isCompare
    ? 'Routes compared live'
    : liveMissing
    ? 'No current rate today'
    : live?.label || strategy.hero_return_label || 'Multi-step strategy';

  return (
    <Card
      className={cn(
        'overflow-hidden border-2 border-primary/30',
        compact ? 'border-primary/20' : 'shadow-lg'
      )}
    >
      <CardHeader className={cn('pb-3', compact && 'pb-2')}>
        {/* Phone (below sm, owner's tests 21/11/2026, B4): the number
            block goes under the title, on one line, at body size. A
            7.5rem column with "Compare" in text-3xl cut the word
            ("Compar") and left the title two words per line. */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-primary bg-primary/10 px-2 py-0.5 rounded-full flex items-center gap-1">
                <Award className="w-3 h-3" />
                Pro Strategy
              </span>
              <DifficultyBadge level={strategy.difficulty} />
              {strategy.is_premium === false && (
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                  Free in trial
                </span>
              )}
            </div>
            <CardTitle
              className={cn('leading-tight', compact ? 'text-base' : 'text-xl')}
            >
              {strategy.title}
            </CardTitle>
            {live?.verifiedAt ? (
              <DataAge verifiedAt={live.verifiedAt} className="mt-1" />
            ) : (
              reviewedLabel(strategy.updated_at) && (
                <p className="mt-1 text-[11px] leading-none text-muted-foreground">
                  {reviewedLabel(strategy.updated_at)}
                </p>
              )
            )}
            {strategy.description && !compact && (
              <CardDescription className="mt-1.5 leading-relaxed">
                {strategy.description}
              </CardDescription>
            )}
          </div>

          {/* Hero return badge. Width-capped so a long label ("NX 10% or
              an Avios bonus, compared live") wraps under the number
              instead of squeezing the title to one word per line on a
              phone (owner, 23/10/2026). */}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 sm:block sm:shrink-0 sm:text-right sm:max-w-[11rem]">
            <div
              className={cn(
                'font-extrabold gradient-text leading-none text-base',
                compact ? 'sm:text-xl' : 'sm:text-3xl'
              )}
            >
              {isCompare ? 'Compare' : !liveMissing && headline ? headline : '★'}
            </div>
            <div className="text-xs sm:text-[10px] uppercase tracking-wider text-muted-foreground sm:mt-1">
              {heroLabel}
            </div>
            {/* The card's % is never in the number above (owner,
                05/11/2026, option a). */}
            {!isCompare && live?.cardPct > 0 && (
              <div className="text-xs sm:text-[10px] text-muted-foreground sm:mt-0.5">
                + {live.cardPct}% if you pay with a card
              </div>
            )}
          </div>
        </div>

        {/* Tags chips */}
        {!compact && strategy.tags?.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {strategy.tags.slice(0, 5).map((t) => (
              <span
                key={t}
                className="text-[10px] text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded"
              >
                {t}
              </span>
            ))}
          </div>
        )}
      </CardHeader>

      <CardContent className={cn('pt-0', compact && 'pb-3')}>
        {/* Toggle steps button (for compact) */}
        {compact && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-1 text-xs font-semibold text-primary mb-2 hover:underline"
          >
            {open ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
            {open
              ? `Hide ${steps.length} steps`
              : `Show ${steps.length} steps`}
          </button>
        )}

        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              {strategy.live_compare && strategy.target_store_id && !locked && (
                <LiveCompare
                  storeId={strategy.target_store_id}
                  amount={amount}
                  onAmountChange={onAmountChange}
                />
              )}
              <ol className="space-y-0 pl-0">
                {steps.map((step, i) => (
                  <Step
                    key={i}
                    step={step}
                    idx={i}
                    onOpen={onOpenStep}
                    locked={locked}
                    live={live?.liveSteps?.[i] || null}
                  />
                ))}
              </ol>

              {locked && (
                <div className="mt-2 p-3 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm">
                    <Sparkles className="w-4 h-4 text-primary" />
                    <span className="font-semibold">Unlock the action links</span>
                  </div>
                  <Button
                    size="sm"
                    onClick={onLockedClick}
                    className="shrink-0"
                  >
                    Upgrade
                  </Button>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bonus points footer (for compact cards collapsed) */}
        {!open && strategy.bonus_points != null && (
          <p className="text-xs text-sky-700 dark:text-sky-300 font-medium">
            + {strategy.bonus_points.toLocaleString('en-GB')}{' '}
            {strategy.bonus_points_program?.split(' ').slice(-1)[0] || 'pts'} per £100
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export default CuratedStrategyCard;
