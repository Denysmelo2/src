// The landing page's best route, worked out on the server (Edge Function
// public-best-route, lib/publicBestRoute.js; handover 17/12/2026 part B,
// offer tables closed to anon in 0062). Run here with a fake Supabase
// client, and the committed bundle checked against a fresh build.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';

register('./helpers/aliasLoader.mjs', import.meta.url);
const { loadPublicBestRoute, publicRouteResult, isStoreId, routeHasNx } = await import('../src/lib/publicBestRoute.js');
const { ordinal, lockedTitle, readPublicAnswer } = await import('../src/lib/publicRoute.js');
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

test('one store: the 3rd best route, the count of the better ones, and nothing else', async () => {
  const result = await loadPublicBestRoute(fakeClient(TABLES), STORE_ID);
  assert.deepEqual(Object.keys(result).sort(), ['amount', 'locked', 'rank', 'route', 'store']);
  assert.deepEqual(result.store, { id: STORE_ID, slug: 'currys', name: 'Currys' });
  assert.equal(result.amount, 50);
  assert.equal(result.rank, 3);
  assert.equal(result.locked, 2);
  assert.ok(result.route.display.startsWith('£'));
  // No better route's numbers or platforms in what goes to the browser.
  const sent = JSON.stringify(result);
  assert.equal(sent.includes('rate'), false);
  // Ranked: JamDoughnut + TopCashback, TopCashback, Rakuten, ... -> Rakuten.
  assert.deepEqual(result.route.steps, ['Rakuten']);
  assert.equal(/TopCashback|JamDoughnut/.test(sent), false);
});

test('a store in the NX network: NX never reaches the visitor', async () => {
  const tables = {
    ...TABLES,
    stores: [{ ...TABLES.stores[0], in_nx_network: true }],
    cashback_offers: [
      offer({ id: 'n1', platform: 'NX Rewards', rate: 10, affiliate_link: 'https://www.nxrewards.com/' }),
      ...TABLES.cashback_offers,
    ],
  };
  const result = await loadPublicBestRoute(fakeClient(tables), STORE_ID);
  assert.equal(result.rank, 3);
  assert.equal(result.locked, 2);
  assert.equal(/\bnx\b|nx\s*rewards|nxrewards/i.test(JSON.stringify(result)), false);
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

// Route items as lib/bestRoute.js ranks them, highest £ first.
const STORE = { id: STORE_ID, slug: 'x', name: 'X' };
const auto = (platform, gbp, extra = {}) => ({
  source: 'auto',
  title: platform,
  gbpReturn: gbp,
  gbpReturnDisplay: `£${gbp.toFixed(2)}`,
  strategy: { layers: [{ platform, kind: 'cashback', affiliateLink: null }] },
  ...extra,
});
const NX_TEXT = /\bnx\b|nx[\s_-]*rewards/i;

test('NX first, others 2nd and 3rd: shows the 3rd, 2 locked', () => {
  const r = publicRouteResult({ store: STORE, routes: [auto('NX Rewards', 5), auto('Rakuten', 3), auto('Quidco', 2)] });
  assert.equal(r.rank, 3);
  assert.equal(r.locked, 2);
  assert.deepEqual(r.route.steps, ['Quidco']);
  assert.equal(NX_TEXT.test(JSON.stringify(r)), false);
});

test('NX in 3rd place: shows the 4th, rank 4, still 2 locked', () => {
  const routes = [auto('Rakuten', 5), auto('Quidco', 4), auto('NX Rewards', 3.5), auto('JamDoughnut', 1)];
  const r = publicRouteResult({ store: STORE, routes });
  assert.equal(r.rank, 4);
  assert.equal(r.locked, 2);
  assert.deepEqual(r.route.steps, ['JamDoughnut']);
  assert.equal(NX_TEXT.test(JSON.stringify(r)), false);
});

test('NX in any layer of a stack, or in a curated title, is skipped', () => {
  const stack = auto('JamDoughnut', 3, {
    title: 'JamDoughnut + NX',
    strategy: { layers: [{ platform: 'JamDoughnut', kind: 'gift_card' }, { platform: 'nxrewards', kind: 'cashback' }] },
  });
  const curated = { source: 'curated', title: 'NX or Avios: which pays more', gbpReturn: 2.8, gbpReturnDisplay: '£2.80', curated: {} };
  assert.equal(routeHasNx(stack), true);
  assert.equal(routeHasNx(curated), true);
  assert.equal(routeHasNx(auto('Quidco', 1)), false);
  const r = publicRouteResult({ store: STORE, routes: [auto('Rakuten', 5), auto('Quidco', 4), stack, curated, auto('TCB', 1)] });
  assert.equal(r.rank, 5);
  assert.deepEqual(r.route.steps, ['TCB']);
  assert.equal(NX_TEXT.test(JSON.stringify(r)), false);
});

test('only 2 routes: no route shown, both locked', () => {
  const r = publicRouteResult({ store: STORE, routes: [auto('NX Rewards', 5), auto('Quidco', 2)] });
  assert.equal(r.route, null);
  assert.equal(r.rank, null);
  assert.equal(r.locked, 2);
  assert.equal(NX_TEXT.test(JSON.stringify(r)), false);
});

test('1 route, or only NX below the 2 best: no route, the count locked', () => {
  assert.equal(publicRouteResult({ store: STORE, routes: [auto('Quidco', 2)] }).locked, 1);
  const r = publicRouteResult({ store: STORE, routes: [auto('Rakuten', 5), auto('Quidco', 4), auto('NX Rewards', 3)] });
  assert.equal(r.route, null);
  assert.equal(r.locked, 2);
  assert.equal(NX_TEXT.test(JSON.stringify(r)), false);
});

test('no route at all: nothing shown, nothing locked; routes with no money do not count', () => {
  const r = publicRouteResult({ store: STORE, routes: [] });
  assert.equal(r.route, null);
  assert.equal(r.locked, 0);
  assert.equal(publicRouteResult({ store: STORE, routes: [auto('Quidco', 0)] }).locked, 0);
});

test('page texts: ordinals and the locked title', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd']);
  assert.equal(lockedTitle(2, 'Boots', true), '2 better routes at Boots');
  assert.equal(lockedTitle(1, 'Boots', true), '1 better route at Boots');
  assert.equal(lockedTitle(2, 'Boots', false), 'We found 2 routes at Boots');
  assert.equal(lockedTitle(1, 'Boots', false), 'We found 1 route at Boots');
});

test('the page reads the new answer, and hides the route of an old-style answer', () => {
  const route = { title: 'Quidco', steps: ['Quidco'], display: '£2.00', pct: 4 };
  assert.deepEqual(readPublicAnswer({ route, rank: 3, locked: 2 }), { route, rank: 3, locked: 2, hasPage: false });
  assert.deepEqual(readPublicAnswer({ route, rank: 3, locked: 2, has_page: true }), { route, rank: 3, locked: 2, hasPage: true });
  assert.deepEqual(readPublicAnswer({ route: null, rank: null, locked: 1 }), { route: null, rank: null, locked: 1, hasPage: false });
  // The function before 18/12 (f) sent its BEST route (maybe NX) and `others`.
  assert.deepEqual(readPublicAnswer({ route, others: 3 }), { route: null, rank: null, locked: 2, hasPage: false });
  assert.deepEqual(readPublicAnswer({ route: null, others: 0 }), { route: null, rank: null, locked: 0, hasPage: false });
  assert.deepEqual(readPublicAnswer(null), { route: null, rank: null, locked: 0, hasPage: false });
});

test('the Edge Function bundle is up to date (run `npm run build:edge`)', async () => {
  const [fresh, committed] = await Promise.all([buildEngine(), readFile(ENGINE_OUT, 'utf8')]);
  assert.equal(committed === fresh, true, 'supabase/functions/public-best-route/engine.js is stale: run npm run build:edge');
});
