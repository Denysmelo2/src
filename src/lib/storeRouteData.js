// The data behind one store's routes, read with any Supabase client: the
// site's (hooks/useCatalog.js, signed in) and the public-best-route Edge
// Function's (service role, for the landing page with no login). One copy
// of these reads, so /compare and the landing page always use the same
// offers (handover 17/12/2026, part B; anon reads closed in 0062).

import { hiddenBeforeIso } from '@/lib/dataFreshness';
import { computeCuratedLive, liveStepKind, stepStoreSlugs } from '@/lib/curatedReturn';

/**
 * Every offer of one store, active and verified in the last STALE_DAYS:
 * { cashbackOffers, pointOffers, giftCardOffers, bonusOffers,
 *   studentOffers, error }. A main table that fails comes back as null
 * (the caller keeps what it had) and sets `error`; the bonus and student
 * reads fall back to [] so they never hide the other offers.
 */
export async function fetchStoreOffers(client, storeId) {
  const cutoff = hiddenBeforeIso();
  const [cbRes, ptRes, gcRes, bnRes, stRes, snRes, tmRes, sxRes] = await Promise.all([
    client
      .from('cashback_offers')
      .select('id, store_id, platform, rate, rate_breakdown, affiliate_link, conditions, last_verified_at, is_active')
      .eq('store_id', storeId)
      .eq('is_active', true)
      .gte('last_verified_at', cutoff)
      .order('rate', { ascending: false }),
    client
      .from('point_offers')
      .select('id, store_id, airline, earn_rate, affiliate_link, booster_available, conditions, last_verified_at, is_active')
      .eq('store_id', storeId)
      .eq('is_active', true)
      .gte('last_verified_at', cutoff)
      .order('earn_rate', { ascending: false }),
    client
      .from('gift_card_offers')
      .select('id, store_id, platform, discount_pct, affiliate_link, conditions, valid_to, last_verified_at, is_active')
      .eq('store_id', storeId)
      .eq('is_active', true)
      .gte('last_verified_at', cutoff)
      .order('discount_pct', { ascending: false }),
    // Fixed "N Avios per order" bonuses (0035), e.g. Sainsbury's
    // Grocery: 700 / 800 / 100 Avios by customer type and channel.
    client
      .from('point_bonus_offers')
      .select('id, store_id, airline, bonus_points, customer_type, channel, min_spend, affiliate_link, conditions, last_verified_at')
      .eq('store_id', storeId)
      .eq('is_active', true)
      .gte('last_verified_at', cutoff)
      .order('bonus_points', { ascending: false }),
    // Student discounts (0045). Read for everyone; the pages show
    // them only when user_profiles.is_student is true.
    client
      .from('student_offers')
      .select('id, store_id, platform, discount_pct, title, channel, last_verified_at')
      .eq('store_id', storeId)
      .eq('is_active', true)
      .gte('last_verified_at', cutoff)
      .order('discount_pct', { ascending: false }),
    // The shop's name on the platform when it differs ("Currys
    // Partsmaster" on NX), src 0047. On its own: before the column
    // exists this read fails and only the step text goes back to
    // the store's name, never the offers above (lesson of 17/11).
    client
      .from('cashback_offers')
      .select('id, source_name')
      .eq('store_id', storeId)
      .eq('is_active', true)
      .not('source_name', 'is', null),
    // The shop's "Terms & Exclusions" (Rakuten), src 0050. On its own
    // for the same reason: before the column exists only "See terms"
    // is missing.
    client
      .from('cashback_offers')
      .select('id, terms')
      .eq('store_id', storeId)
      .eq('is_active', true)
      .not('terms', 'is', null),
    // The full student offer (src 0056, 11/12/2026): general or not,
    // £ amount, conditions, text, terms, how to redeem, end date. On
    // its own like the two above: before 0056 this read fails and the
    // rows stay what they were (every one a general discount).
    client
      .from('student_offers')
      .select('id, is_general, discount_gbp, conditions, description, terms, how_to_redeem, ends_at')
      .eq('store_id', storeId)
      .eq('is_active', true)
      .gte('last_verified_at', cutoff),
    ]);
  const sourceNames = new Map(snRes?.error ? [] : (snRes?.data || []).map((r) => [r.id, r.source_name]));
  const terms = new Map(tmRes?.error ? [] : (tmRes?.data || []).map((r) => [r.id, r.terms]));
  const studentExtra = new Map(sxRes?.error ? [] : (sxRes?.data || []).map((r) => [r.id, r]));
  return {
    cashbackOffers: cbRes.error
      ? null
      : (cbRes.data || []).map((o) => ({
          ...o,
          ...(sourceNames.has(o.id) ? { source_name: sourceNames.get(o.id) } : {}),
          ...(terms.has(o.id) ? { terms: terms.get(o.id) } : {}),
        })),
    pointOffers: ptRes.error ? null : ptRes.data || [],
    giftCardOffers: gcRes.error ? null : gcRes.data || [],
    bonusOffers: bnRes.error ? [] : bnRes.data || [],
    studentOffers: stRes.error ? [] : (stRes.data || []).map((r) => ({ ...r, ...(studentExtra.get(r.id) || {}) })),
    error: gcRes.error || ptRes.error || cbRes.error || null,
  };
}

/**
 * Today's rates for the live steps of these curated strategies, and each
 * strategy with `live` attached (lib/curatedReturn.js). Offers follow the
 * site-wide rule: active and verified in the last STALE_DAYS.
 *
 * contextStoreId is the store being looked at (Compare, store page); a
 * live step with no store_slug reads its rate there, else at the
 * strategy's target store.
 */
export async function attachLiveReturns(client, strategies, contextStoreId = null) {
  const list = strategies || [];
  if (list.length === 0) return list;
  const slugs = stepStoreSlugs(list);
  const ids = new Set();
  if (contextStoreId) ids.add(contextStoreId);
  for (const s of list) {
    const needsDefault = (Array.isArray(s.steps) ? s.steps : []).some(
      (st) => liveStepKind(st) && !st.store_slug
    );
    if (needsDefault && s.target_store_id) ids.add(s.target_store_id);
  }

  const storesBySlug = new Map();
  const storesById = new Map();
  const giftCards = new Map();
  const cashback = new Map();
  const ors = [];
  if (ids.size) ors.push(`id.in.(${[...ids].join(',')})`);
  if (slugs.length) ors.push(`slug.in.(${slugs.map((x) => `"${x}"`).join(',')})`);
  if (ors.length) {
    const { data: stores, error } = await client
      .from('stores')
      .select('id, slug, name')
      .or(ors.join(','));
    if (error) console.warn('[curated live] stores:', error.message);
    for (const st of stores || []) {
      storesById.set(st.id, st);
      storesBySlug.set(st.slug, st);
    }
  }
  const storeIds = [...storesById.keys()];
  if (storeIds.length) {
    const cutoff = hiddenBeforeIso();
    const [gc, cb] = await Promise.all([
      client
        .from('gift_card_offers')
        .select('store_id, platform, discount_pct, conditions, valid_to, last_verified_at, affiliate_link')
        .in('store_id', storeIds)
        .eq('is_active', true)
        .gte('last_verified_at', cutoff),
      client
        .from('cashback_offers')
        .select('store_id, platform, rate, last_verified_at, affiliate_link')
        .in('store_id', storeIds)
        .eq('is_active', true)
        .gte('last_verified_at', cutoff),
    ]);
    if (gc.error) console.warn('[curated live] gift cards:', gc.error.message);
    if (cb.error) console.warn('[curated live] cashback:', cb.error.message);
    for (const o of gc.data || []) {
      if (!giftCards.has(o.store_id)) giftCards.set(o.store_id, []);
      giftCards.get(o.store_id).push(o);
    }
    for (const o of cb.data || []) {
      if (!cashback.has(o.store_id)) cashback.set(o.store_id, []);
      cashback.get(o.store_id).push(o);
    }
  }

  const ctx = { contextStoreId, storesBySlug, storesById, giftCards, cashback };
  return list.map((s) => ({ ...s, live: computeCuratedLive(s, ctx) }));
}

/**
 * The curated strategies for one store (its own, those that list it, and
 * those for its categories), each with today's `live` return; one whose
 * live step has no rate today is left out. Sorted by today's %, then
 * display_order.
 */
export async function fetchCuratedStrategies(client, storeId, storeCategories = null) {
  const cats = Array.isArray(storeCategories)
    ? storeCategories.filter(Boolean)
    : storeCategories
    ? [storeCategories]
    : [];

  // PostgREST OR filter: target_store_id = X
  //   OR applicable_store_ids contains X
  //   OR applicable_categories overlaps store.category[]
  // .cs.{...} = contains; .ov.{...} = overlap (array operators).
  const filters = [`target_store_id.eq.${storeId}`, `applicable_store_ids.cs.{${storeId}}`];
  if (cats.length > 0) {
    // Quote each value safely. Categories don't contain commas in our data.
    const wrap = cats.map((c) => `"${c}"`).join(',');
    filters.push(`applicable_categories.ov.{${wrap}}`);
  }

  const { data, error } = await client
    .from('curated_strategies')
    .select(
      'id, slug, title, description, hero_return_pct, hero_return_label, bonus_points, bonus_points_program, difficulty, category, tags, target_store_id, applicable_store_ids, applicable_categories, steps, is_premium, playbook_only, display_order, updated_at, live_compare'
    )
    .eq('is_active', true)
    .eq('playbook_only', false)
    .or(filters.join(','))
    .order('display_order', { ascending: true });
  if (error) console.warn('[curated strategies] error:', error.message);
  let withLive = [];
  try {
    withLive = await attachLiveReturns(client, data || [], storeId);
  } catch (err) {
    console.warn('[curated strategies] live rates:', err?.message || err);
  }
  return (
    withLive
      .filter((s) => s.live && s.live.missing.length === 0)
      // Stable: equal % keeps display_order from the query.
      .sort((a, b) => (b.live.pct ?? -1) - (a.live.pct ?? -1))
  );
}

/** Active miles programmes (with conversion_rate), as useMilesPrograms reads them. */
export async function fetchMilesPrograms(client) {
  const { data, error } = await client
    .from('miles_programs')
    .select('id, slug, name, conversion_rate, booster_url, is_active')
    .eq('is_active', true)
    .order('name');
  if (error) console.warn('[miles programs] error:', error.message);
  return data || [];
}

/**
 * The platform rows lib/affiliateLinks.js setPlatformReferrals takes, as
 * hooks/usePlatformReferrals reads them: links first, then the referral
 * codes in their own read (src 0051), so a missing column only loses the
 * codes. null when the platforms can't be read.
 */
export async function fetchPlatformReferralRows(client) {
  const base = await client.from('platform').select('code, slug, name, affiliate_url');
  if (base.error) return null;
  const codes = await client
    .from('platform')
    .select('code, referral_code, referral_reward, referral_note')
    .not('referral_code', 'is', null);
  const byCode = new Map(codes.error ? [] : (codes.data || []).map((r) => [r.code, r]));
  return (base.data || []).map((r) => ({ ...r, ...(byCode.get(r.code) || {}) }));
}
