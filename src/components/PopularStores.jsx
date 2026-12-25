// "Popular stores" on the landing page (handover 25/12/2026): links to the
// public store pages, /cashback/:slug, that Google can follow. The list of
// stores with a page comes from the public-best-route Edge Function; until
// it answers (or if it can't) the section stays hidden, so no link can lead
// to a 404.

import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { pickPopular } from '@/lib/popularStores';
import { storePagePath } from '@/lib/publicRoute';

export function PopularStores() {
  const [stores, setStores] = useState([]);

  useEffect(() => {
    let alive = true;
    supabase.functions
      .invoke('public-best-route', { body: { list: true } })
      .then(({ data, error }) => {
        if (!alive || error || !Array.isArray(data?.stores)) return;
        setStores(pickPopular(data.stores));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (stores.length === 0) return null;
  return (
    <section id="popular-stores" className="container mx-auto px-4 pb-16 md:pb-20 scroll-mt-20">
      <div className="max-w-4xl mx-auto">
        <h2 className="text-2xl md:text-3xl font-extrabold tracking-tight mb-2 text-center">Popular stores</h2>
        <p className="text-muted-foreground mb-6 text-center">Today's cashback, gift-card and Avios routes at the stores people check most.</p>
        <ul className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
          {stores.map((s) => (
            <li key={s.slug}>
              {/* A full page load: these pages are served by the server, not this app. */}
              <a
                href={storePagePath(s.slug)}
                className="flex items-center min-h-[44px] rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium hover:border-primary hover:text-primary"
              >
                {s.name} cashback
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default PopularStores;
