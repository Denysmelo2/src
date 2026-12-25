// Landing page: "See the best way to buy at any store", with no account
// (handover 17/12/2026, part B). The visitor picks one store and sees one
// route for a £50 example, from the same engine as /compare, run on the
// server (Edge Function public-best-route, lib/publicBestRoute.js). Since
// 18/12/2026 (f) that is the 3rd best route, never NX; the 2 better ones
// sit blurred above it, behind the signup button. After 3 stores the
// signup invite replaces the search (lib/publicRoute.js; a nudge, not a
// lock).

import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ExternalLink, Lock, Search, Store as StoreIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStoreSearch } from '@/hooks/useCatalog';
import { usePublicBestRoute } from '@/hooks/usePublicBestRoute';
import { trackEvent } from '@/lib/observability';
import {
  PUBLIC_EXAMPLE_GBP,
  PUBLIC_STORE_LIMIT,
  ordinal,
  lockedTitle,
  storePagePath,
  readViewedStores,
  canViewStore,
  recordViewedStore,
} from '@/lib/publicRoute';

const SIGNUP_TEXT = 'Create a free account to see every route and save your stores';
// The locked block (handover 18/12/2026 f): what the visitor gets, with
// the two objections (price and time) answered. "No card needed" only
// while the landing's trial still says so (LandingPage.jsx).
const UNLOCK_TEXT = 'Unlock the best routes, free';
const UNLOCK_NOTE = 'Free account in 30 seconds · No card needed';

function safeStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * The routes that pay more, blurred: only how many there are reaches the
 * page (the function never sends them). Sits above the visible route, so
 * the visitor sees there is something better higher up.
 */
function LockedRoutes({ count, store, hasRoute, onSignup }) {
  return (
    <div className="rounded-xl border border-primary/40 bg-primary/5 p-5 space-y-3">
      <ul className="space-y-2" aria-label={`${count} locked ${count === 1 ? 'route' : 'routes'}`}>
        {Array.from({ length: count }).map((_, i) => (
          <li key={i} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background p-3">
            <span aria-hidden="true" className="flex items-center gap-3 select-none blur-sm">
              <span className="h-4 w-28 sm:w-40 rounded bg-muted-foreground/30" />
              <span className="h-5 w-14 rounded bg-primary/30" />
            </span>
            <span className="flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground shrink-0">
              <Lock className="w-3 h-3" aria-hidden="true" />
              {hasRoute ? 'Pays more' : 'Locked'}
            </span>
          </li>
        ))}
      </ul>
      <div className="text-center space-y-2 pt-1">
        <p className="font-semibold">{lockedTitle(count, store.name, hasRoute)}</p>
        <Button className="h-auto whitespace-normal py-2" onClick={() => onSignup('locked_routes')}>
          {UNLOCK_TEXT}
          <ArrowRight className="ml-2 w-4 h-4" />
        </Button>
        <p className="text-xs text-muted-foreground">{UNLOCK_NOTE}</p>
      </div>
    </div>
  );
}

function RouteResult({ store, onSignup }) {
  // Worked out on the server (Edge Function public-best-route): one route
  // (the 3rd best, never NX) and how many better ones there are (up to 2).
  const { route: view, rank, locked, hasPage, loading, failed } = usePublicBestRoute(store);

  useEffect(() => {
    if (!loading) {
      trackEvent('public_route_view', { store: store.slug, has_route: Boolean(view), rank: rank || null, locked });
    }
  }, [loading, store.slug, view, rank, locked]);

  if (loading) {
    return <p className="text-sm text-muted-foreground py-6">Working out the routes at {store.name}…</p>;
  }
  if (!view && locked === 0) {
    return (
      <div className="py-6 space-y-3">
        <p className="text-base">
          {failed ? (
            <>We couldn't work out the route for <strong>{store.name}</strong> just now. Please try again in a moment.</>
          ) : (
            <>We don't have a checked cashback or rewards rate for <strong>{store.name}</strong> today.</>
          )}
        </p>
        <Button variant="outline" className="h-auto whitespace-normal py-2" onClick={() => onSignup('no_route')}>
          {SIGNUP_TEXT}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-left">
      {locked > 0 && <LockedRoutes count={locked} store={store} hasRoute={Boolean(view)} onSignup={onSignup} />}

      {view && (
        <div className="rounded-xl border border-border bg-muted/30 p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">
            {ordinal(rank)} best route today
          </p>
          <p className="text-2xl md:text-3xl font-extrabold">
            {view.display} back <span className="text-base md:text-lg font-semibold text-muted-foreground">on a £{PUBLIC_EXAMPLE_GBP} shop at {store.name} ({view.pct}%)</span>
          </p>
          {view.steps.length > 0 && (
            <ol className="mt-4 space-y-2">
              {view.steps.map((s, i) => (
                <li key={i} className="flex items-center gap-3 text-sm">
                  <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center shrink-0">
                    {i + 1}
                  </span>
                  <span className="font-medium">{s}</span>
                </li>
              ))}
            </ol>
          )}
          {view.openUrl && (
            <Button asChild variant="outline" className="mt-4">
              <a href={view.openUrl} target="_blank" rel="noopener noreferrer sponsored">
                {view.openLabel}
                <ExternalLink className="ml-2 w-4 h-4" />
              </a>
            </Button>
          )}
        </div>
      )}

      {locked === 0 && (
        <Button variant="outline" className="h-auto whitespace-normal py-2" onClick={() => onSignup('after_route')}>
          {SIGNUP_TEXT}
        </Button>
      )}
      {view && hasPage && store.slug && (
        // A full page load: /cashback/:slug is served by the server, not this app.
        <p className="text-sm">
          <a href={storePagePath(store.slug)} className="font-medium text-primary hover:underline">
            See {store.name} page
          </a>
        </p>
      )}
      {view && (
        <p className="text-xs text-muted-foreground">
          Example for a £{PUBLIC_EXAMPLE_GBP} purchase, from the rates we checked most recently. Some links are affiliate
          links: we may earn a commission, and it doesn't change your price.
        </p>
      )}
    </div>
  );
}

export function PublicBestRoute() {
  const navigate = useNavigate();
  const storage = useMemo(safeStorage, []);
  const [viewed, setViewed] = useState(() => readViewedStores(storage));
  const [query, setQuery] = useState('');
  const [store, setStore] = useState(null);
  const [limitHit, setLimitHit] = useState(false);
  const typed = query.trim();
  const { stores, loading } = useStoreSearch(typed, { limit: 8, startsWith: true });

  const pick = (s) => {
    setQuery('');
    if (!canViewStore(viewed, s.id)) {
      setStore(null);
      setLimitHit(true);
      return;
    }
    setViewed((v) => recordViewedStore(storage, v, s.id));
    setLimitHit(false);
    setStore(s);
  };

  const onSignup = (source) => {
    trackEvent('public_route_signup_click', { store: store?.slug || null, source });
    navigate('/auth/signup');
  };

  const left = Math.max(0, PUBLIC_STORE_LIMIT - viewed.length);

  return (
    <section id="best-route" className="container mx-auto px-4 py-16 md:py-20 scroll-mt-20">
      <div className="max-w-2xl mx-auto text-center">
        <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight mb-3">See the best way to buy at any store</h2>
        <p className="text-muted-foreground mb-6">
          Pick a store. We'll show you a way to get money back on a £{PUBLIC_EXAMPLE_GBP} shop, and how many routes pay even more. No account needed.
        </p>

        {limitHit ? (
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-6 space-y-3">
            <p className="font-semibold">You've looked at {PUBLIC_STORE_LIMIT} stores.</p>
            <p className="text-sm text-muted-foreground">Create a free account to check any store, see every route and save your favourites.</p>
            <Button className="h-auto whitespace-normal py-2" onClick={() => onSignup('limit')}>
              {SIGNUP_TEXT}
              <ArrowRight className="ml-2 w-4 h-4" />
            </Button>
          </div>
        ) : (
          <div className="relative text-left">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type a store, e.g. Currys"
              aria-label="Search a store"
              className="pl-9 h-12 text-base"
            />
            {typed && (
              <ul className="absolute z-20 mt-1 w-full rounded-lg border border-border bg-background shadow-lg max-h-72 overflow-auto">
                {loading && <li className="px-4 py-3 text-sm text-muted-foreground">Searching…</li>}
                {!loading && stores.length === 0 && (
                  <li className="px-4 py-3 text-sm text-muted-foreground">No store found for “{typed}”.</li>
                )}
                {!loading &&
                  stores.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => pick(s)}
                        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted focus:bg-muted focus:outline-none"
                      >
                        <StoreIcon className="w-4 h-4 text-muted-foreground" />
                        <span>{s.name}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            )}
            {!store && (
              <p className="mt-2 text-xs text-muted-foreground text-center">
                {left > 0 ? `You can check ${left} ${left === 1 ? 'store' : 'stores'} without an account.` : ''}
              </p>
            )}
          </div>
        )}

        {store && !limitHit && (
          <div className="mt-6">
            <RouteResult key={store.id} store={store} onSignup={onSignup} />
          </div>
        )}
      </div>
    </section>
  );
}

export default PublicBestRoute;
