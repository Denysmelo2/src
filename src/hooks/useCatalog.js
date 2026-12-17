import { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { hiddenBeforeIso } from '@/lib/dataFreshness';
import { fetchStoreOffers, fetchCuratedStrategies, attachLiveReturns, fetchMilesPrograms } from '@/lib/storeRouteData';
import { studentBadgeOffer } from '@/lib/studentDiscount';

/**
 * useStores — list of UK retailers from public.stores.
 * @param {{ featuredOnly?: boolean }} [opts]
 */
export function useStores({ featuredOnly = false } = {}) {
  const [stores, setStores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    // The stores table has 11K+ rows but PostgREST has a hard server-
    // side cap of 1000 per request that .range() can't override (the
    // Supabase default `db-max-rows` is 1000). Paginate manually until
    // we've drained the catalogue or the page returns < pageSize.
    // 2026-05-19: switched from single .range() (which was silently
    // truncating profile search past letter B) to true pagination.
    const PAGE_SIZE = 1000;
    const fetchAll = async () => {
      const all = [];
      let from = 0;
      while (true) {
        let q = supabase
          .from('stores')
          .select('id, slug, name, category, is_featured, logo_url, domain, in_nx_network')
          .eq('is_active', true)
          .order('name')
          .range(from, from + PAGE_SIZE - 1);
        if (featuredOnly) q = q.eq('is_featured', true);
        const { data, error } = await q;
        if (error) {
          if (alive) setError(error);
          break;
        }
        if (!data?.length) break;
        all.push(...data);
        if (data.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }
      if (alive) {
        setStores(all);
        setLoading(false);
      }
    };
    fetchAll().catch((err) => {
      if (!alive) return;
      console.warn('[useStores] unexpected error:', err);
      setError(err);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [featuredOnly]);

  return { stores, loading, error };
}

/**
 * useNxStoreCount — how many stores have a live NX Rewards offer today
 * (active, verified in the last 30 days: the site's own rule), for the
 * Dashboard's "NX 10% at N+ stores" (owner's tests 21/11/2026, C6). One
 * offer per store and platform, so counting offers counts stores.
 * null while loading or on error.
 */
export function useNxStoreCount() {
  const [count, setCount] = useState(null);
  useEffect(() => {
    let alive = true;
    supabase
      .from('cashback_offers')
      .select('id', { count: 'exact', head: true })
      .eq('platform', 'NX Rewards')
      .eq('is_active', true)
      .gte('last_verified_at', hiddenBeforeIso())
      .then(({ count: c, error }) => {
        if (alive && !error) setCount(c ?? null);
      });
    return () => {
      alive = false;
    };
  }, []);
  return count;
}

/**
 * useStoreSearch — server-side search across the full stores catalogue.
 *
 * The plain `useStores()` above can only see the first ~1000 rows
 * because Supabase / PostgREST caps responses regardless of the
 * `.range()` we pass. That broke search for everything past "B".
 *
 * This hook ALWAYS asks Postgres to filter via ILIKE, so even Tesco
 * (alphabetically late in a 10K catalogue) is reachable. Returns
 * featured stores when the query is empty.
 *
 * @param {string} query           the typed search term ('' = featured)
 * @param {{ limit?: number }} [opts]
 */
export function useStoreSearch(query, { limit = 24, startsWith = false } = {}) {
  const [stores, setStores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [totalMatching, setTotalMatching] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const q = String(query || '').trim();

    const fetch = async () => {
      // No search → featured stores. Use head:true count query then a
      // capped result so we can display "X featured of 10K total".
      if (q.length === 0) {
        const { data, error } = await supabase
          .from('stores')
          .select('id, slug, name, category, is_featured, logo_url, domain, in_nx_network')
          .eq('is_active', true)
          .eq('is_featured', true)
          .order('name')
          .limit(limit);
        if (!alive) return;
        if (error) console.warn('[useStoreSearch featured]', error.message);
        setStores(data || []);
        setTotalMatching(data?.length || 0);
        setLoading(false);
        return;
      }

      // With search: case-insensitive ILIKE on name. `startsWith=true`
      // forces a prefix match ("sain" → "Sainsbury's" ✓, NOT
      // "All Saints"), which is the right UX for an autocomplete
      // dropdown. `startsWith=false` keeps the fuzzy %X% behaviour
      // used by the Search page where mid-string matches are useful
      // ("tesco" finds "Tesco Travel Insurance" too).
      // `escaped` makes %_\ literal so users can't accidentally inject
      // SQL wildcards from the search box.
      const escaped = q.replace(/[%_\\]/g, (c) => `\\${c}`);
      const pattern = startsWith ? `${escaped}%` : `%${escaped}%`;
      const [{ data, error }, { count, error: countErr }] = await Promise.all([
        supabase
          .from('stores')
          .select('id, slug, name, category, is_featured, logo_url, domain, in_nx_network')
          .eq('is_active', true)
          .ilike('name', pattern)
          .order('name')
          .limit(limit),
        supabase
          .from('stores')
          .select('id', { count: 'exact', head: true })
          .eq('is_active', true)
          .ilike('name', pattern),
      ]);
      if (!alive) return;
      if (error) console.warn('[useStoreSearch results]', error.message);
      if (countErr) console.warn('[useStoreSearch count]', countErr.message);
      setStores(data || []);
      setTotalMatching(count || 0);
      setLoading(false);
    };

    fetch();
    return () => {
      alive = false;
    };
  }, [query, limit, startsWith]);

  return { stores, loading, totalMatching };
}

/**
 * useLiveStoreIds — which of `storeIds` have at least one live offer:
 * active and verified in the last 30 days (hiddenBeforeIso, the site's
 * rule), in cashback, gift card, points or fixed-bonus offers. Used by
 * the store searches to list stores with offers first (handover
 * 14/11/2026, task E, lib/storeSearch.js).
 *
 * Returns a Set of ids, or null while it loads (callers then keep the
 * plain name order). Only the ids passed in are looked up, 100 per
 * request, so a search never reads whole offer tables.
 */
const LIVE_OFFER_TABLES = ['cashback_offers', 'gift_card_offers', 'point_offers', 'point_bonus_offers'];

export function useLiveStoreIds(storeIds) {
  const key = [...new Set((storeIds || []).filter(Boolean))].sort().join(',');
  const [live, setLive] = useState(null);

  useEffect(() => {
    const ids = key ? key.split(',') : [];
    if (!ids.length) {
      setLive(new Set());
      return undefined;
    }
    let alive = true;
    setLive(null);
    const cutoff = hiddenBeforeIso();
    const CHUNK = 100;
    const requests = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      for (const table of LIVE_OFFER_TABLES) {
        requests.push(
          supabase
            .from(table)
            .select('store_id')
            .in('store_id', chunk)
            .eq('is_active', true)
            .gte('last_verified_at', cutoff)
        );
      }
    }
    Promise.all(requests)
      .then(async (results) => {
        if (!alive) return;
        const found = new Set();
        for (const { data, error } of results) {
          if (error) {
            // Unknown is not "no offers": keep the plain order.
            console.warn('[useLiveStoreIds]', error.message);
            setLive(null);
            return;
          }
          for (const r of data || []) found.add(r.store_id);
        }
        setLive(found);
      })
      .catch((err) => {
        if (alive) {
          console.warn('[useLiveStoreIds] unexpected error:', err);
          setLive(null);
        }
      });
    return () => {
      alive = false;
    };
  }, [key]);

  return live;
}

/**
 * useStoreBySlug — single store row matched by slug.
 */
export function useStoreBySlug(slug) {
  const [store, setStore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!slug) {
      setStore(null);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    supabase
      .from('stores')
      .select('id, slug, name, category, is_featured, logo_url, domain, in_nx_network')
      .eq('slug', slug)
      .eq('is_active', true)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setError(error);
        else setStore(data);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  return { store, loading, error };
}

/**
 * useStoreOffers — cashback + point + gift card offers for a store,
 * with Realtime updates on all three tables.
 */
export function useStoreOffers(storeId) {
  const [cashbackOffers, setCashbackOffers] = useState([]);
  const [pointOffers, setPointOffers] = useState([]);
  const [giftCardOffers, setGiftCardOffers] = useState([]);
  const [bonusOffers, setBonusOffers] = useState([]);
  const [studentOffers, setStudentOffers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!storeId) {
      setCashbackOffers([]);
      setPointOffers([]);
      setGiftCardOffers([]);
      setBonusOffers([]);
      setStudentOffers([]);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);

    // Offers not verified in STALE_DAYS are hidden (see hiddenBeforeIso).
    // Recomputed on every fetch so a long-open page keeps the same rule.
    const fetchAll = () => fetchStoreOffers(supabase, storeId);

    // A table that failed keeps what was shown before (lib/storeRouteData.js
    // returns null for it).
    const apply = (r) => {
      if (!alive) return;
      if (r.error) setError(r.error);
      if (r.cashbackOffers) setCashbackOffers(r.cashbackOffers);
      if (r.pointOffers) setPointOffers(r.pointOffers);
      if (r.giftCardOffers) setGiftCardOffers(r.giftCardOffers);
      setBonusOffers(r.bonusOffers || []);
      setStudentOffers(r.studentOffers || []);
      setLoading(false);
    };

    fetchAll().then(apply);

    // Realtime: refetch on any change to this store's rows on any of the three offer tables
    const refresh = () => fetchAll().then(apply);
    const channel = supabase
      .channel(`store_offers:${storeId}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cashback_offers',  filter: `store_id=eq.${storeId}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'point_offers',     filter: `store_id=eq.${storeId}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gift_card_offers', filter: `store_id=eq.${storeId}` }, refresh)
      .subscribe();

    return () => {
      alive = false;
      supabase.removeChannel(channel);
    };
  }, [storeId]);

  return { cashbackOffers, pointOffers, giftCardOffers, bonusOffers, studentOffers, loading, error };
}

/** is_general and discount_gbp of the student rows of these stores (src
 *  0056), by row id; empty before 0056 (every row then is general). */
async function readStudentExtra(storeIds, cutoff) {
  const out = new Map();
  for (let i = 0; i < storeIds.length; i += 100) {
    const { data, error } = await supabase
      .from('student_offers')
      .select('id, is_general, discount_gbp')
      .in('store_id', storeIds.slice(i, i + 100))
      .eq('is_active', true)
      .gte('last_verified_at', cutoff);
    if (error) return new Map();
    for (const r of data || []) out.set(r.id, r);
  }
  return out;
}

/**
 * useStudentStoreMap — the best student discount today (Student Beans or
 * UNiDAYS) for each of `storeIds`: Map storeId → {platform, label, pct,
 * channel}, or null while loading. Same freshness rule as every offer
 * (hiddenBeforeIso). Used by the searches: students get a badge, others
 * do not see stores whose only offer is a student discount
 * (lib/studentDiscount.js studentSearchView). 100 ids per request.
 */
export function useStudentStoreMap(storeIds) {
  const key = [...new Set((storeIds || []).filter(Boolean))].sort().join(',');
  const [map, setMap] = useState(null);

  useEffect(() => {
    const ids = key ? key.split(',') : [];
    if (!ids.length) {
      setMap(new Map());
      return undefined;
    }
    let alive = true;
    setMap(null);
    const cutoff = hiddenBeforeIso();
    const requests = [];
    for (let i = 0; i < ids.length; i += 100) {
      requests.push(
        supabase
          .from('student_offers')
          .select('id, store_id, platform, discount_pct, channel, title')
          .in('store_id', ids.slice(i, i + 100))
          .eq('is_active', true)
          .gte('last_verified_at', cutoff)
      );
    }
    Promise.all(requests)
      .then(async (results) => {
        if (!alive) return;
        const rowsByStore = new Map();
        for (const { data, error } of results) {
          if (error) {
            // Unknown is not "none": leave the lists as they are.
            console.warn('[useStudentStoreMap]', error.message);
            setMap(new Map());
            return;
          }
          for (const r of data || []) {
            if (!rowsByStore.has(r.store_id)) rowsByStore.set(r.store_id, []);
            rowsByStore.get(r.store_id).push(r);
          }
        }
        // Since 11/12/2026 every store with a student offer is listed for
        // students, and its badge shows the best general offer or, without
        // one, the other offer's short text (lib/studentDiscount.js).
        // is_general / discount_gbp are read on their own (src 0056).
        const extra = await readStudentExtra([...rowsByStore.keys()], cutoff);
        if (!alive) return;
        const out = new Map();
        for (const [id, rows] of rowsByStore) {
          const best = studentBadgeOffer(rows.map((r) => ({ ...r, ...(extra.get(r.id) || {}) })));
          if (best) out.set(id, best);
        }
        setMap(out);
      })
      .catch((err) => {
        if (alive) {
          console.warn('[useStudentStoreMap] unexpected error:', err);
          setMap(new Map());
        }
      });
    return () => {
      alive = false;
    };
  }, [key]);

  return map;
}


/**
 * useCuratedStrategies — multi-step "Pro Strategies" curated from
 * Bárbara's playbook (ebook). These are the marquee multi-platform
 * routes (e.g. "Buy a Sainsbury's gift card on EverUp → open Sainsbury's
 * from the Avios eStore → pay with the gift card → scan Nectar").
 *
 * Targeting model:
 *   - target_store_id            — primary store the strategy is for
 *   - applicable_store_ids[]     — extra stores it also works at
 *   - applicable_categories[]    — whole categories (text[] match)
 *
 * Pass `storeId` and (optionally) the store's category array. Each
 * strategy comes back with `live` (today's return, lib/curatedReturn.js);
 * one whose live step has no rate today is left out rather than shown
 * with an old number. Sorted by today's % (then display_order).
 * `hero_return_pct` is no longer used for any number (04/11/2026).
 *
 * `playbook_only = true` strategies (Ribbon, Revolut Ultra, etc.) are
 * NEVER returned here — they only show in /playbook. They wouldn't
 * make sense as the answer to "best deal at Tesco?".
 */
export function useCuratedStrategies(storeId, storeCategories = null) {
  const [strategies, setStrategies] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!storeId) {
      setStrategies([]);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);

    fetchCuratedStrategies(supabase, storeId, storeCategories).then((shown) => {
      if (!alive) return;
      setStrategies(shown);
      setLoading(false);
    });

    return () => {
      alive = false;
    };
  }, [storeId, JSON.stringify(storeCategories || null)]);

  return { strategies, loading };
}

/**
 * useCuratedPlaybook — the full playbook catalog for /playbook.
 * Includes lifestyle strategies (Ribbon, Revolut Ultra, Monzo+PayPoint,
 * Fuel) that are NOT tied to a single store but are valuable on their
 * own. Returns ALL active strategies, sorted by category then by
 * display_order.
 */
export function useCuratedPlaybook() {
  const [strategies, setStrategies] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    supabase
      .from('curated_strategies')
      .select(
        'id, slug, title, description, hero_return_pct, hero_return_label, bonus_points, bonus_points_program, difficulty, category, tags, target_store_id, applicable_store_ids, steps, is_premium, playbook_only, display_order, updated_at, live_compare'
      )
      .eq('is_active', true)
      .order('display_order', { ascending: true })
      .then(async ({ data, error }) => {
        if (error) console.warn('[useCuratedPlaybook] error:', error.message);
        // The playbook is a guide: a strategy whose live step has no
        // rate today stays listed, but the card shows no number for it.
        let withLive = data || [];
        try {
          withLive = await attachLiveReturns(supabase, data || []);
        } catch (err) {
          console.warn('[useCuratedPlaybook] live rates:', err?.message || err);
        }
        if (!alive) return;
        setStrategies(withLive);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return { strategies, loading };
}

/**
 * usePlatformsExplained — editorial descriptions of every cashback /
 * loyalty / bank platform we support, used by `/learn/platforms`.
 *
 * Powered by `public.platforms_explained` (RLS read-only).
 */
export function usePlatformsExplained() {
  const [platforms, setPlatforms] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    supabase
      .from('platforms_explained')
      .select(
        'id, slug, name, category, one_liner, description, typical_rate_label, difficulty, pros, cons, signup_url, homepage_url, logo_url, brand_color, payout_method, min_payout, approval_window, tags, is_featured, display_order, pricing_tiers'
      )
      .eq('is_active', true)
      .order('display_order', { ascending: true })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) console.warn('[usePlatformsExplained] error:', error.message);
        setPlatforms(data || []);
        setLoading(false);
      });
    return () => { alive = false; };
  }, []);

  return { platforms, loading };
}

/**
 * useMilesPrograms — all active airline / loyalty programs (with conversion_rate).
 */
export function useMilesPrograms() {
  const [programs, setPrograms] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetchMilesPrograms(supabase).then((rows) => {
      if (!alive) return;
      setPrograms(rows);
      setLoading(false);
    }, (err) => {
      if (!alive) return;
      console.warn('[useMilesPrograms] unexpected error:', err);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, []);

  return { programs, loading };
}

/**
 * useHotDeals — admin-curated featured deals from public.hot_deals,
 * filtered server-side to currently-active items in their valid window
 * via the public-read RLS policy. Live updates via Realtime.
 */
export function useHotDeals({ limit = 8 } = {}) {
  const [deals, setDeals] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    const fetchAll = () =>
      supabase
        .from('hot_deals')
        .select(
          'id, title, description, platform, badge, rate_display, cta_url, rank, valid_from, valid_to, store:stores(id, slug, name, category, domain, logo_url)'
        )
        .order('rank', { ascending: true })
        .limit(limit);

    fetchAll().then(({ data }) => {
      if (!alive) return;
      setDeals(data || []);
      setLoading(false);
    });

    // Realtime: refetch on any change to hot_deals
    const channel = supabase
      .channel(`hot_deals:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hot_deals' }, () => {
        fetchAll().then(({ data }) => {
          if (!alive) return;
          setDeals(data || []);
        });
      })
      .subscribe();

    return () => {
      alive = false;
      supabase.removeChannel(channel);
    };
  }, [limit]);

  return { deals, loading };
}

/**
 * useAdminHotDeals — full CRUD on the hot_deals table for admins.
 * Admins see ALL rows (including scheduled / inactive) thanks to the
 * `hot_deals_admin_read` RLS policy plus the public-read policy.
 */
export function useAdminHotDeals() {
  const [deals, setDeals] = useState([]);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    const { data } = await supabase
      .from('hot_deals')
      .select(
        'id, title, description, store_id, platform, badge, rate_display, cta_url, rank, valid_from, valid_to, is_active, created_at, updated_at, store:stores(id, slug, name)'
      )
      .order('rank', { ascending: true });
    setDeals(data || []);
    setLoading(false);
  };

  useEffect(() => {
    refresh();
  }, []);

  const create = async (payload) => {
    const { data, error } = await supabase
      .from('hot_deals')
      .insert(payload)
      .select(
        'id, title, description, store_id, platform, badge, rate_display, cta_url, rank, valid_from, valid_to, is_active, created_at, updated_at, store:stores(id, slug, name)'
      )
      .single();
    if (error) throw error;
    setDeals((prev) => [...prev, data].sort((a, b) => a.rank - b.rank));
    return data;
  };

  const update = async (id, patch) => {
    const { data, error } = await supabase
      .from('hot_deals')
      .update(patch)
      .eq('id', id)
      .select(
        'id, title, description, store_id, platform, badge, rate_display, cta_url, rank, valid_from, valid_to, is_active, created_at, updated_at, store:stores(id, slug, name)'
      )
      .single();
    if (error) throw error;
    setDeals((prev) => prev.map((d) => (d.id === id ? data : d)).sort((a, b) => a.rank - b.rank));
    return data;
  };

  const remove = async (id) => {
    await supabase.from('hot_deals').delete().eq('id', id);
    setDeals((prev) => prev.filter((d) => d.id !== id));
  };

  return { deals, loading, refresh, create, update, remove };
}

/**
 * usePlatforms — all active reward providers, optionally filtered by type.
 * @param {{ type?: 'cashback'|'gift_card'|'card'|'bank_offer' }} [opts]
 */
export function usePlatforms({ type } = {}) {
  const [platforms, setPlatforms] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    let q = supabase
      .from('platform')
      .select('id, code, slug, name, type, base_rate_display, notes, is_active')
      .eq('is_active', true)
      .order('name');
    if (type) q = q.eq('type', type);
    q.then(({ data, error }) => {
      if (!alive) return;
      if (error) console.warn('[usePlatforms] error:', error.message);
      setPlatforms(data || []);
      setLoading(false);
    }, (err) => {
      if (!alive) return;
      console.warn('[usePlatforms] unexpected error:', err);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [type]);

  return { platforms, loading };
}
