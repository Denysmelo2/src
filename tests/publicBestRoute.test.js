// The landing page's best route, worked out on the server (Edge Function
// public-best-route, lib/publicBestRoute.js; handover 17/12/2026 part B,
// offer tables closed to anon in 0062). Run here with a fake Supabase
// client, and the committed bundle checked against a fresh build.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';

register('./helpers/aliasLoader.mjs', import.meta.url);
const { loadPublicBestRoute, publicRouteResult, isStoreId } = await import('../src/lib/publicBestRoute.js');
const { buildEngine, ENGINE_OUT } = await import('../scripts/build-edge-engine.mjs');

const NOW = new Date().toISOString();
const STORE_ID = '11111111-2222-3333-4444-555555555555';

// A tiny stand-in for supabase-js: from(table) -> chainable filters,
// awaited as { data, error }. Only eq/in filters are applied.
function fakeClient(tables) {
  const reads = [];
  return {
    reads,
    from(table) {
      const filters = [];
      let single = false;
      const q = {
        select: () => q, order: () => q, gte: () => q, not: () => q, or: () => q, limit: () => q,
        eq: (k, v) => (filters.push((r) => r[k] === v), q),
        in: (k, vs) => (filters.push((r) => vs.includes(r[k])), q),
        maybeSingle: () => ((single = true), q),
        then(ok, bad) {
          reads.push(table);
          const rows = (tables[table] || []).filter((r) => filters.every((f) => f(r)));
          return Promise.resolve({ data: single ? rows[0] || null : rows, error: null }).then(ok, bad);
        },
      };
      return q;
    },
  };
}

const offer = (o) => ({ store_id: STORE_ID, is_active: true, last_verified_at: NOW, ...o });
const TABLES = {
  stores: [{ id: STORE_ID, slug: 'currys', name: 'Currys', category: ['electronics'], is_active: true, in_nx_network: false }],
  cashback_offers: [
    offer({ id: 'c1', platform: 'Quidco', rate: 4 }),
    offer({ id: 'c2', platform: 'TopCashback', rate: 6, affiliate_link: 'https://www.topcashback.co.uk/currys/' }),
    offer({ id: 'c3', platform: 'Rakuten', rate: 5 }),
  ],
  point_offers: [],
  gift_card_offers: [offer({ id: 'g1', platform: 'JamDoughnut', discount_pct: 2 })],
  point_bonus_offers: [],
  student_offers: [offer({ id: 's1', platform: 'unidays', discount_pct: 30, title: '30% off' })],
  curated_strategies: [],
  miles_programs: [],
  platform: [],
};

test('one store: the best route, the count of the others, and nothing else', async () => {
  const result = await loadPublicBestRoute(fakeClient(TABLES), STORE_ID);
  assert.deepEqual(Object.keys(result).sort(), ['amount', 'others', 'route', 'store']);
  assert.deepEqual(result.store, { id: STORE_ID, slug: 'currys', name: 'Currys' });
  assert.equal(result.amount, 50);
  assert.ok(result.route.display.startsWith('£'));
  assert.ok(result.route.pct >= 6, String(result.route.pct));
  assert.ok(result.others >= 1 && result.others <= 3);
  // No other route's numbers or platforms in what goes to the browser.
  const sent = JSON.stringify(result);
  assert.equal(sent.includes('Quidco'), false);
  assert.equal(sent.includes('rate'), false);
});

test('student offers never reach the visitor, even when they would be the best', async () => {
  const result = await loadPublicBestRoute(fakeClient(TABLES), STORE_ID);
  assert.equal(/unidays|30%/i.test(JSON.stringify(result)), false);
});

test('an unknown, inactive or malformed store gives null without reading offers', async () => {
  const client = fakeClient(TABLES);
  assert.equal(await loadPublicBestRoute(client, '99999999-2222-3333-4444-555555555555'), null);
  assert.equal(await loadPublicBestRoute(client, "x' or 1=1"), null);
  assert.equal(client.reads.includes('cashback_offers'), false);
  assert.equal(isStoreId(STORE_ID), true);
  assert.equal(isStoreId('currys'), false);
});

test('no route means no others either', () => {
  const r = publicRouteResult({ store: { id: STORE_ID, slug: 'x', name: 'X' }, best: null, routes: [] });
  assert.equal(r.route, null);
  assert.equal(r.others, 0);
});

test('the Edge Function bundle is up to date (run `npm run build:edge`)', async () => {
  const [fresh, committed] = await Promise.all([buildEngine(), readFile(ENGINE_OUT, 'utf8')]);
  assert.equal(committed === fresh, true, 'supabase/functions/public-best-route/engine.js is stale: run npm run build:edge');
});
