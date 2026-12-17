// The landing page's best route with no account (handover 17/12/2026,
// part B): what it shows and the 3-store limit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/aliasLoader.mjs', import.meta.url);
const { bestRouteForStore } = await import('../src/lib/bestRoute.js');
const {
  publicRouteView,
  readViewedStores,
  canViewStore,
  recordViewedStore,
  PUBLIC_STORAGE_KEY,
  PUBLIC_STORE_LIMIT,
} = await import('../src/lib/publicRoute.js');

const NOW = new Date().toISOString();
const STORE = { id: 's1', slug: 'currys', name: 'Currys', category: ['electronics'], in_nx_network: false };
const cashback = (platform, rate, affiliate_link = null) => ({ platform, rate, affiliate_link, is_active: true, last_verified_at: NOW });
const gift = (platform, discount_pct) => ({ platform, discount_pct, is_active: true, last_verified_at: NOW });

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
}

test('the view shows the best route\'s platforms, £ and % for £50, and its affiliate link', () => {
  const { best } = bestRouteForStore({
    store: STORE,
    amount: 50,
    offers: { cashbackOffers: [cashback('Quidco', 4), cashback('TopCashback', 6, 'https://www.topcashback.co.uk/currys/')] },
    includeStacks: true,
  });
  const view = publicRouteView(best, 50);
  assert.equal(view.display, '£3.00');
  assert.equal(view.pct, 6);
  assert.deepEqual(view.steps, ['TopCashback']);
  assert.equal(view.openUrl, 'https://www.topcashback.co.uk/currys/');
  assert.equal(view.openLabel, 'Open TopCashback');
});

test('a stack lists its platforms in order, the gift card named as one', () => {
  const { best } = bestRouteForStore({
    store: STORE,
    amount: 50,
    offers: { cashbackOffers: [cashback('OtherBack', 3)], giftCardOffers: [gift('JamDoughnut', 8)] },
    includeStacks: true,
  });
  const view = publicRouteView(best, 50);
  assert.equal(best.strategy.type, 'stack');
  assert.equal(view.steps.length, 2);
  assert.ok(view.steps.some((s) => /gift card$/.test(s)), view.steps.join(' | '));
});

test('no route, or a route worth nothing, gives no view', () => {
  assert.equal(publicRouteView(null), null);
  assert.equal(publicRouteView({ source: 'auto', gbpReturn: 0, strategy: { layers: [] } }), null);
});

test('student offers never reach the public view', () => {
  const { routes } = bestRouteForStore({
    store: STORE,
    amount: 50,
    offers: { studentOffers: [{ platform: 'unidays', discount_pct: 20, title: '20% off', is_active: true, last_verified_at: NOW }] },
    includeStacks: true,
    isStudent: false,
  });
  assert.equal(routes.some((r) => r.strategy?.type === 'student'), false);
});

test('a curated route shows its title and no link', () => {
  const view = publicRouteView({ source: 'curated', title: 'Uber gift card + Avios', gbpReturn: 4, gbpReturnDisplay: '£4.00' }, 50);
  assert.deepEqual(view.steps, ['Uber gift card + Avios']);
  assert.equal(view.openUrl, null);
});

test('3 stores per visitor; a store already seen opens again', () => {
  const storage = memoryStorage();
  let viewed = readViewedStores(storage);
  assert.deepEqual(viewed, []);
  for (const id of ['a', 'b', 'c']) {
    assert.equal(canViewStore(viewed, id), true);
    viewed = recordViewedStore(storage, viewed, id);
  }
  assert.equal(PUBLIC_STORE_LIMIT, 3);
  assert.equal(canViewStore(viewed, 'd'), false);
  assert.equal(canViewStore(viewed, 'b'), true);
  assert.equal(recordViewedStore(storage, viewed, 'b'), viewed); // no double count
  assert.deepEqual(readViewedStores(storage), ['a', 'b', 'c']);
});

test('a broken or missing storage never breaks the page', () => {
  assert.deepEqual(readViewedStores(memoryStorage({ [PUBLIC_STORAGE_KEY]: '{not json' })), []);
  assert.deepEqual(readViewedStores(null), []);
  const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.deepEqual(readViewedStores(throwing), []);
  assert.deepEqual(recordViewedStore(throwing, [], 'a'), ['a']);
});
