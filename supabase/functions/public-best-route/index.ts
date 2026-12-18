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
// Request:  POST { "store_id": "<uuid>" }
// Response: 200 { store, amount, route, rank, locked }  |  404 { error }  |  400 { error }
//
// verify_jwt = false (supabase/config.toml): the site calls it with the
// publishable key, which is not a JWT; there is nothing private here.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { loadPublicBestRoute, isStoreId } from './engine.js';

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

  let storeId: unknown = null;
  try {
    storeId = (await req.json())?.store_id;
  } catch {
    return json(400, { error: 'invalid body' });
  }
  if (!isStoreId(storeId)) return json(400, { error: 'store_id must be a store uuid' });

  try {
    const result = await loadPublicBestRoute(supabase, storeId as string);
    if (!result) return json(404, { error: 'store not found' });
    // Rates change a few times a day: a short cache keeps repeat looks cheap.
    return json(200, result, { 'Cache-Control': 'public, max-age=300' });
  } catch (err) {
    console.error('[public-best-route]', storeId, (err as Error)?.message || err);
    return json(500, { error: 'could not work out the route' });
  }
});
