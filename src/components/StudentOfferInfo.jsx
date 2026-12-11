// The full student offer (owner, 11/12/2026, 02:14; handover
// docs/HANDOVER_CLAUDE_CODE_2026-12-11-estudantes-todas-as-lojas.md):
// platform, title, conditions, where it works, how to use it, its text,
// end date and terms ("See terms", as for Rakuten). No link and no code:
// the student gets the code in the platform's app after verifying.
// Both platforms are shown when both have an offer. Only for users with
// "I'm a student" (the pages decide). A non-general offer, or any offer on
// a store with no cashback, is information only: no calculation here.
//
// Colours (handover 11/12/2026 d): the block was a light sky box whose
// text used the theme's colours, unreadable in dark mode. It now sits on
// the theme's own card colours (bg-card, text-card-foreground, muted text
// as everywhere else), so every theme keeps its contrast, with a sky
// accent border; the sky labels have a lighter shade in dark mode. All
// text ≥ 4.5:1 (WCAG AA) in light and dark.
import { GraduationCap } from 'lucide-react';
import {
  studentOffersForStore,
  studentWhere,
  studentValidUntil,
  studentTermsLines,
  pctText,
} from '@/lib/studentDiscount';

function OfferBlock({ o, best }) {
  const terms = studentTermsLines(o);
  const until = studentValidUntil(o);
  return (
    <li className="space-y-1">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-sky-800 dark:text-sky-300">{o.label}</span>
        {best && <span className="text-[10px] font-semibold uppercase text-sky-700 dark:text-sky-300">· best today</span>}
        {o.isGeneral && <span className="text-[10px] text-muted-foreground">· {pctText(o.pct)} on the whole order</span>}
      </div>
      <div className="font-semibold leading-snug">{o.title || (o.pct != null ? `${pctText(o.pct)} off` : 'Student offer')}</div>
      {o.conditions && <div className="text-sm text-muted-foreground">{o.conditions}</div>}
      <dl className="text-sm grid grid-cols-[auto,1fr] gap-x-3 gap-y-0.5">
        <dt className="text-muted-foreground">Where</dt>
        <dd>{studentWhere(o)}</dd>
        {o.howToRedeem && (
          <>
            <dt className="text-muted-foreground">How to use</dt>
            <dd>{o.howToRedeem}</dd>
          </>
        )}
        {until && (
          <>
            <dt className="text-muted-foreground">Ends</dt>
            <dd>{until.replace(/^Valid until /, '')}</dd>
          </>
        )}
      </dl>
      {o.description && <p className="text-sm text-muted-foreground whitespace-pre-line">{o.description}</p>}
      {terms.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer font-medium underline underline-offset-2">See terms</summary>
          <ul className="mt-1 space-y-0.5 text-muted-foreground list-disc pl-4">
            {terms.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/**
 * rows: student_offers rows of one store (useStoreOffers). `noCashback`:
 * the store has no cashback, so there is no calculation at all (owner's
 * rule): the card says so.
 */
export function StudentOfferInfo({ rows, noCashback = false, className = '' }) {
  const offers = studentOffersForStore(rows);
  if (!offers.length) return null;
  const general = offers.filter((o) => o.isGeneral);
  return (
    <div className={`rounded-lg border border-sky-300 border-l-4 border-l-sky-600 bg-card text-card-foreground p-4 space-y-3 dark:border-sky-800 dark:border-l-sky-400 ${className}`}>
      <div className="flex items-center gap-2 text-sky-800 dark:text-sky-300">
        <GraduationCap className="w-4 h-4 shrink-0" />
        <span className="font-semibold text-sm">Student {offers.length > 1 ? 'offers' : 'offer'}</span>
      </div>
      <ul className="space-y-4">
        {offers.map((o) => (
          <OfferBlock key={o.platform} o={o} best={offers.length > 1 && general.length > 1 && o === general[0]} />
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Get the code or iD in the platform&rsquo;s app after verifying you&rsquo;re a student.
        {noCashback
          ? ' This store has no cashback on SnapGain, so there is nothing to calculate: this is the offer as the platform shows it.'
          : offers.some((o) => !o.isGeneral)
          ? ' An offer that is not on the whole order is shown as it is and is not added to the routes.'
          : ''}
      </p>
    </div>
  );
}

export default StudentOfferInfo;
