// public-best-route — the landing page's "See the best way to buy at any
// store" (handover 17/12/2026, part B).
//
// A visitor with no login can't read the offer tables since 0062. This
// function reads them with the service role and sends back ONE route of a
// store for a £50 example (platforms in order, £, %, the first platform's
// link): since 18/12/2026 (f) the 3rd best, never one with NX Rewards,
// plus how many better routes exist (`locked`, 0..2). Never the better
// routes, never NX, never the tables.
//
// The route comes from engine.js, a bundle of src/lib/publicBestRoute.js
// and the /compare engine (npm run build:edge). Deploy BOTH files.
//
// Since 25/12/2026 it also feeds the public store pages, /cashback/:slug
// (lib/publicStorePage.js): the same route, plus the history of the shown
// route's platform, a count of rate changes, student yes/no and similar
// stores. Only stores with 3+ platforms (no NX, no retired) get a page.
//
// Requests (POST):
//   { "store_id": "<uuid>" }  -> 200 { store, amount, route, rank, locked, has_page }
//   { "slug": "boots" }       -> 200 { store, amount, route, rank, locked, history,
//                                      history_label, history_unit, changes90,
//                                      student, related, updated_at }
//                                404 when the store has no page
//   { "list": true }          -> 200 { stores: [{ slug, name, updated_at }] }
// Errors: 400 { error } | 404 { error } | 500 { error }
//
// verify_jwt = false (supabase/config.toml): the site calls it with the
// publishable key, which is not a JWT; there is nothing private here.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { loadPublicBestRoute, isStoreId, isSlug, hasStorePage, loadPublicStorePage, loadPageList } from './engine.js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(status: number, body: unknown, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', ...extra },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method not allowed' });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) || {};
  } catch {
    return json(400, { error: 'invalid body' });
  }

  try {
    if (body.list === true) {
      const stores = await loadPageList(supabase);
      // The list changes once a day at most: the sitemap and the landing
      // read it.
      return json(200, { stores }, { 'Cache-Control': 'public, max-age=3600' });
    }
    if (body.slug !== undefined) {
      if (!isSlug(body.slug)) return json(400, { error: 'slug must be a store slug' });
      const page = await loadPublicStorePage(supabase, body.slug as string);
      if (!page) return json(404, { error: 'no page for this store' });
      return json(200, page, { 'Cache-Control': 'public, max-age=300' });
    }
    const storeId = body.store_id;
    if (!isStoreId(storeId)) return json(400, { error: 'store_id must be a store uuid' });
    const result = await loadPublicBestRoute(supabase, storeId as string, undefined, hasStorePage);
    if (!result) return json(404, { error: 'store not found' });
    // Rates change a few times a day: a short cache keeps repeat looks cheap.
    return json(200, result, { 'Cache-Control': 'public, max-age=300' });
  } catch (err) {
    console.error('[public-best-route]', JSON.stringify(body).slice(0, 120), (err as Error)?.message || err);
    return json(500, { error: 'could not work out the route' });
  }
});
