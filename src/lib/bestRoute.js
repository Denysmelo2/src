// bestRoute — the best route of ONE store, with the same engine as /compare
// (handover 17/12/2026, parts B and C: "B e C podem usar a mesma função";
// docs/HANDOVER_CLAUDE_CODE_2026-12-17-email-todos-rota-sem-login-onboarding.md).
//
// /compare, the onboarding's "Your first saving" step and (later) the
// public search on the home page all rank a store's routes here, so the
// rules hold everywhere at once:
//   * computeStrategies (lib/strategies.js): no Rakuten or NX stacked with
//     a gift card, student offers with no link and no code, stacks only for
//     subscribers, wallet-only filter;
//   * curated routes priced with today's rates; a curated copy of an
//     automatic route rides along as its guide (lib/rankRoutes.js);
//   * the user's best saved card inside each total (lib/cardEarn.js);
//   * best £ first, an automatic route winning a tie.
//
// No React here: tests/bestRoute.test.js runs it with the alias loader.

import { computeStrategies } from '@/lib/strategies';
import { rankRoutes, splitCurated, mergeCopies } from '@/lib/rankRoutes';
import { withCard, cardInclLine } from '@/lib/cardEarn';
import { curatedGbp } from '@/lib/curatedReturn';
import { oldestVerifiedAt } from '@/lib/dataFreshness';

/** A curated strategy as a route item (moved from ComparePage). Today's
 *  return from today's rates (lib/curatedReturn.js), never the typed
 *  hero_return_pct. The card step is out of it (owner, 05/11/2026, option
 *  a), and so are the strategy's bonus Avios: both can be had on any
 *  route, so they are shown beside the route, not ranked. */
export function curatedToItem(curated, amount) {
  const total = curatedGbp(curated.live, amount) || 0;
  return {
    source: 'curated',
    id: `curated-${curated.id}`,
    title: curated.title,
    subtitle: curated.live?.label || curated.hero_return_label,
    gbpReturn: total,
    gbpReturnDisplay: `£${total.toFixed(2)}`,
    difficulty: curated.difficulty,
    // Age of the oldest live rate used; null when no step reads one.
    verifiedAt: curated.live?.verifiedAt || null,
    curated,
  };
}

/** An automatic route as a route item (moved from ComparePage). Its date
 *  is the oldest of its layers: a stack has no single date
 *  (lib/dataFreshness.js). */
export function autoToItem(s) {
  return {
    source: 'auto',
    id: s.id || `auto-${Math.random()}`,
    title: s.title,
    subtitle: s.subtitle,
    gbpReturn: Number(s.gbpReturn) || 0,
    gbpReturnDisplay: s.gbpReturnDisplay,
    verifiedAt: oldestVerifiedAt(s.layers),
    strategy: s,
  };
}

/**
 * The ranked route items of a store from its automatic strategies and its
 * curated ones: { routes, compare }. `compare`: the curated "compare"
 * cards, which are not routes (lib/rankRoutes.js splitCurated).
 */
export function rankItems({ autoStrategies = [], curatedStrategies = [], amount = 0, bestCard = null }) {
  const { ranked, compare } = splitCurated(curatedStrategies);
  const a = Number(amount) || 0;
  const { curated, auto } = mergeCopies(
    ranked.map((c) => curatedToItem(c, a)),
    (autoStrategies || []).map(autoToItem)
  );
  // The card is added after mergeCopies (which compares the routes
  // without it) and before ranking, so the order follows what the user
  // really gets.
  return { routes: rankRoutes([...curated, ...auto].map((it) => withCard(it, a, bestCard))), compare };
}

/**
 * The best route of one store for `amount` £:
 *   { best, routes } — best is null when the store has no route.
 * offers: { cashbackOffers, pointOffers, giftCardOffers, bonusOffers,
 * studentOffers }, as useStoreOffers returns them. `includeStacks`:
 * subscribers and admins. `isStudent`: only "I'm a student" gets student
 * routes.
 */
export function bestRouteForStore({
  store,
  amount,
  offers = {},
  milesPrograms = [],
  curatedStrategies = [],
  userWallet = null,
  includeStacks = false,
  isStudent = false,
  bestCard = null,
}) {
  const a = Number(amount) || 0;
  if (!store || !(a > 0)) return { best: null, routes: [] };
  const autoStrategies = computeStrategies({
    store,
    amount: a,
    cashbackOffers: offers.cashbackOffers || [],
    pointOffers: offers.pointOffers || [],
    giftCardOffers: offers.giftCardOffers || [],
    bonusOffers: offers.bonusOffers || [],
    milesPrograms: milesPrograms || [],
    userWallet,
    includeStacks,
    studentOffers: isStudent ? offers.studentOffers || [] : [],
  });
  const { routes } = rankItems({ autoStrategies, curatedStrategies, amount: a, bestCard });
  const best = routes.find((r) => Number(r.gbpReturn) > 0) || null;
  return { best, routes };
}

/**
 * What the onboarding's "Your first saving" says about a route item:
 * { display: "£4.50" or "£3.00 + 85 Avios", pct: 9 (of the amount, from
 * the £ value), title, cardLine: "incl. 85 Avios from your …" or null }.
 */
export function savingSummary(item, amount) {
  if (!item) return null;
  const a = Number(amount) || 0;
  const gbp = Number(item.gbpReturn) || 0;
  return {
    display: item.gbpReturnDisplay || `£${gbp.toFixed(2)}`,
    gbp,
    pct: a > 0 ? Math.round((gbp / a) * 1000) / 10 : 0,
    title: item.title || '',
    cardLine: cardInclLine(item),
  };
}

/**
 * The store for "Your first saving": the first favourite the user picked;
 * else the store with today's highest boost (percentages only: Avios per
 * £ are not comparable); else the first popular store.
 * favourites, featured: stores ({ id, slug, name }); boosts: booster
 * events ({ store, offer_table, new_rate }) with their store attached.
 */
export function pickFirstStore({ favourites = [], boosts = [], featured = [] }) {
  if (favourites[0]) return favourites[0];
  let top = null;
  for (const b of boosts || []) {
    const rate = Number(b?.new_rate);
    if (!b?.store || b.offer_table === 'points' || !Number.isFinite(rate) || rate <= 0) continue;
    if (!top || rate > top.rate) top = { store: b.store, rate };
  }
  if (top) return top.store;
  return featured[0] || null;
}
