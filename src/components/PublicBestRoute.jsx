// Landing page: "See the best way to buy at any store", with no account
// (handover 17/12/2026, part B). The visitor picks one store and sees its
// best route for a £50 example, from the same engine as /compare, run on
// the server (Edge Function public-best-route, lib/publicBestRoute.js). The other routes stay
// blurred behind the signup button, and after 3 stores the signup invite
// replaces the search (lib/publicRoute.js; a nudge, not a lock).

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
  readViewedStores,
  canViewStore,
  recordViewedStore,
} from '@/lib/publicRoute';

const SIGNUP_TEXT = 'Create a free account to see every route and save your stores';

function safeStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function RouteResult({ store, onSignup }) {
  // Worked out on the server (Edge Function public-best-route): only this
  // route and how many others there are (up to 3) reach the page.
  const { route: view, others, loading, failed } = usePublicBestRoute(store);

  useEffect(() => {
    if (!loading) trackEvent('public_route_view', { store: store.slug, has_route: Boolean(view) });
  }, [loading, store.slug, view]);

  if (loading) {
    return <p className="text-sm text-muted-foreground py-6">Working out the best route at {store.name}…</p>;
  }
  if (!view) {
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
      <div className="rounded-xl border border-primary/30 bg-primary/5 p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary mb-1">Best route today</p>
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
          <Button asChild className="mt-4">
            <a href={view.openUrl} target="_blank" rel="noopener noreferrer sponsored">
              {view.openLabel}
              <ExternalLink className="ml-2 w-4 h-4" />
            </a>
          </Button>
        )}
      </div>

      {others > 0 && (
        <div className="relative rounded-xl border border-border overflow-hidden min-h-[11rem]">
          <div aria-hidden="true" className="select-none blur-sm pointer-events-none p-5 space-y-3">
            {Array.from({ length: others }).map((_, i) => (
              <div key={i} className="flex items-center justify-between">
                <span className="h-4 w-40 rounded bg-muted-foreground/30" />
                <span className="h-4 w-16 rounded bg-primary/30" />
              </div>
            ))}
          </div>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/60 p-4 text-center">
            <Lock className="w-5 h-5 text-primary" />
            <p className="text-sm font-medium">
              {others} more {others === 1 ? 'route' : 'routes'} at {store.name}
            </p>
            <Button size="sm" className="h-auto whitespace-normal py-2" onClick={() => onSignup('blurred_routes')}>
              {SIGNUP_TEXT}
            </Button>
          </div>
        </div>
      )}
      {others === 0 && (
        <Button variant="outline" className="h-auto whitespace-normal py-2" onClick={() => onSignup('after_route')}>
          {SIGNUP_TEXT}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">
        Example for a £{PUBLIC_EXAMPLE_GBP} purchase, from the rates we checked most recently. Some links are affiliate
        links: we may earn a commission, and it doesn't change your price.
      </p>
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
          Pick a store. We'll show the route that gives you the most back on a £{PUBLIC_EXAMPLE_GBP} shop. No account needed.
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
