// The best route of one store (handover 17/12/2026, parts B and C): the
// same engine as /compare, run with the real lib/strategies.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/aliasLoader.mjs', import.meta.url);
const { bestRouteForStore, rankItems, savingSummary, pickFirstStore, autoToItem } = await import('../src/lib/bestRoute.js');

const NOW = new Date().toISOString();
const STORE = { id: 's1', slug: 'currys', name: 'Currys', category: ['electronics'], in_nx_network: false };
const cashback = (platform, rate) => ({ platform, rate, is_active: true, last_verified_at: NOW });
const gift = (platform, discount_pct) => ({ platform, discount_pct, is_active: true, last_verified_at: NOW });

test('the best route is the highest £ one, from the /compare engine', () => {
  const { best, routes } = bestRouteForStore({
    store: STORE,
    amount: 50,
    offers: { cashbackOffers: [cashback('Quidco', 4), cashback('Rakuten', 6)] },
  });
  assert.ok(routes.length >= 2);
  assert.equal(best, routes[0]);
  assert.equal(best.gbpReturn, 3); // 6% of £50
  assert.match(best.title, /Rakuten/);
});

test('Rakuten is never stacked with a gift card (the engine\'s rule holds here)', () => {
  const { routes } = bestRouteForStore({
    store: STORE,
    amount: 50,
    offers: { cashbackOffers: [cashback('Rakuten', 6), cashback('OtherBack', 3)], giftCardOffers: [gift('JamDoughnut', 8)] },
    includeStacks: true,
  });
  const stacks = routes.filter((r) => r.strategy?.type === 'stack');
  // Stacks are made (with a platform that allows it), so the check below means something.
  assert.ok(stacks.some((r) => r.strategy.layers.some((l) => l.platform === 'OtherBack')));
  for (const r of routes) {
    const platforms = (r.strategy?.layers || []).map((l) => String(l.platform).toLowerCase());
    assert.equal(platforms.includes('rakuten') && r.strategy.layers.some((l) => l.kind === 'gift_card'), false, r.title);
  }
});

test('the user\'s card goes inside the total (lib/cardEarn.js)', () => {
  const card = { code: 'barclaycard-avios', name: 'Barclaycard Avios', rate: 1, unit: 'avios', perPound: 0.0092 };
  const { best } = bestRouteForStore({ store: STORE, amount: 50, offers: { cashbackOffers: [cashback('Quidco', 4)] }, bestCard: card });
  assert.equal(best.cardUnits, 50);
  assert.equal(best.gbpReturn, 2.46); // £2.00 + 50 Avios × £0.0092
  assert.equal(best.gbpReturnDisplay, '£2.00 + 50 Avios');
  const s = savingSummary(best, 50);
  assert.equal(s.display, '£2.00 + 50 Avios');
  assert.match(s.cardLine, /50 Avios from your Barclaycard Avios/);
  assert.equal(s.pct, 4.9);
});

test('no store, no amount or no offers: no best route', () => {
  assert.deepEqual(bestRouteForStore({ store: null, amount: 50 }), { best: null, routes: [] });
  assert.deepEqual(bestRouteForStore({ store: STORE, amount: 0 }), { best: null, routes: [] });
  assert.equal(bestRouteForStore({ store: STORE, amount: 50, offers: {} }).best, null);
  assert.equal(savingSummary(null, 50), null);
});

test('student routes only for "I\'m a student"', () => {
  const offers = {
    studentOffers: [{ platform: 'studentbeans', discount_pct: 10, is_general: true, is_active: true, title: '10% off', last_verified_at: NOW }],
  };
  const notStudent = bestRouteForStore({ store: STORE, amount: 50, offers, isStudent: false });
  assert.equal(notStudent.routes.some((r) => r.strategy?.type === 'student'), false);
});

test('rankItems: an automatic route wins a tie with a curated one', () => {
  const auto = autoToItem({ id: 'a', title: 'Quidco', gbpReturn: 2, gbpReturnDisplay: '£2.00', layers: [] });
  const { routes } = rankItems({
    autoStrategies: [auto.strategy],
    curatedStrategies: [{ id: 'c', title: 'Curated', live: { pct: 4, liveParts: [] } }],
    amount: 50,
  });
  assert.equal(routes[0].source, 'auto');
});

test('the first store: first favourite, else today\'s top % boost, else the first popular store', () => {
  const fav = { id: 'f', name: 'Fav' };
  const big = { id: 'b', name: 'Big' };
  const pts = { id: 'p', name: 'Points' };
  const pop = { id: 'x', name: 'Popular' };
  const boosts = [
    { store: { id: 's', name: 'Small' }, offer_table: 'cashback', new_rate: 5 },
    { store: big, offer_table: 'gift_card', new_rate: 12 },
    { store: pts, offer_table: 'points', new_rate: 40 },
    { store: null, offer_table: 'cashback', new_rate: 90 },
  ];
  assert.equal(pickFirstStore({ favourites: [fav], boosts, featured: [pop] }), fav);
  assert.equal(pickFirstStore({ favourites: [], boosts, featured: [pop] }), big);
  assert.equal(pickFirstStore({ boosts: [], featured: [pop] }), pop);
  assert.equal(pickFirstStore({}), null);
});
