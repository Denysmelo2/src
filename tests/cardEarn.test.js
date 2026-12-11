// The user's card inside the total on /compare (owner's tests 21/11/2026, A2).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestUserCard, cardSpend, cardGain, withCard, addToDisplay, cardInclLine, cardValuePerPound, cardUnits, addUnitsToDisplay } from '../src/lib/cardEarn.js';

const platformCards = [
  { code: 'chase-uk', name: 'Chase UK Debit', card_earn_rate: 1, card_earn_unit: 'pct' },
  { code: 'amex-gold', name: 'Amex Gold', card_earn_rate: 1, card_earn_unit: 'points', card_point_value_gbp: 0.005 },
  { code: 'barclaycard-avios', name: 'Barclaycard Avios', card_earn_rate: 1, card_earn_unit: 'avios' },
  { code: 'monzo', name: 'Monzo', card_earn_rate: null, card_earn_unit: null },
];

test('the card is valued per £1: pct, Avios at £0.0092, points at their value', () => {
  assert.equal(cardValuePerPound(platformCards[0]), 0.01);
  assert.equal(cardValuePerPound(platformCards[1]), 0.005);
  assert.equal(cardValuePerPound(platformCards[2]), 0.0092);
  assert.equal(cardValuePerPound(platformCards[3]), 0);
  assert.equal(cardValuePerPound({ card_earn_rate: 1, card_earn_unit: 'points' }), 0); // no point value
});

test('the best saved card wins; cards with no rate are ignored', () => {
  const best = bestUserCard([{ card_provider: 'amex-gold' }, { card_provider: 'chase-uk' }, { card_provider: 'monzo' }], platformCards);
  assert.equal(best.name, 'Chase UK Debit');
  assert.equal(bestUserCard([{ card_provider: 'monzo' }, { card_provider: 'Some Bank' }], platformCards), null);
  assert.equal(bestUserCard([], platformCards), null);
});

const card1 = bestUserCard([{ card_provider: 'chase-uk' }], platformCards);
const nx = { source: 'auto', strategy: { type: 'cashback', layers: [{ kind: 'cashback', platform: 'NX Rewards', ratePct: 10 }] }, gbpReturn: 10, gbpReturnDisplay: '£10.00' };

test('owner: a 1% card, Currys £100, NX → £11.00 in the total', () => {
  const r = withCard(nx, 100, card1);
  assert.equal(r.gbpReturn, 11);
  assert.equal(r.gbpReturnDisplay, '£11.00');
  assert.equal(r.baseGbpReturn, 10);
  assert.equal(cardInclLine(r), 'incl. £1.00 from your Chase UK Debit');
});

test('no saved card: the route is unchanged', () => {
  assert.equal(withCard(nx, 100, null), nx);
});

test('the card earns on the money that leaves it', () => {
  // Gift card 5.1% off £100: the card pays £94.90.
  const gc = { source: 'auto', strategy: { type: 'gift_card', layers: [{ kind: 'gift_card', discountPct: 5.1 }] } };
  assert.equal(cardSpend(gc, 100), 94.9);
  assert.equal(cardGain(cardSpend(gc, 100), card1), 0.95);
  // Student 15% then cashback: the card pays the £85.
  const st = { source: 'auto', strategy: { type: 'student', paidAmount: 85, layers: [{ kind: 'student' }, { kind: 'cashback' }] } };
  assert.equal(cardSpend(st, 100), 85);
  // Student 15% then a 5% gift card: the card pays the gift card, £80.75.
  const stGc = { source: 'auto', strategy: { type: 'student', paidAmount: 85, layers: [{ kind: 'student' }, { kind: 'gift_card', discountPct: 5 }] } };
  assert.equal(cardSpend(stGc, 100), 80.75);
  // Pump Up paid by bank transfer: nothing by card.
  const pu = { source: 'auto', strategy: { type: 'gift_card', pumpUp: { byCard: false }, layers: [{ kind: 'gift_card', discountPct: 30 }] } };
  assert.equal(cardSpend(pu, 100), 0);
  // Curated: gift-card step, then cashback.
  const cur = { source: 'curated', curated: { live: { liveParts: [{ kind: 'gift_card', value: 4 }, { kind: 'cashback', value: 2 }] } } };
  assert.equal(cardSpend(cur, 100), 96);
});

test('displays: ranges, points and mixed', () => {
  assert.equal(addToDisplay('£3.00–£10.00', 1), '£4.00–£11.00');
  assert.equal(addToDisplay('600 Avios', 1), '600 Avios + £1.00');
  assert.equal(addToDisplay('£5.10 + 600 Avios', 0.95), '£6.05 + 600 Avios');
  assert.equal(addToDisplay('£5.00', 0), '£5.00');
});

// Handover 11/12/2026 (d): a card that earns Avios or points shows them.
const avCard = bestUserCard([{ card_provider: 'barclaycard-avios' }], platformCards);
const mrCard = bestUserCard([{ card_provider: 'amex-gold' }], platformCards);

test('Avios card: big number in Avios, line with ≈ £ on flights, ranking in £', () => {
  const route = { source: 'auto', strategy: { type: 'cashback', layers: [{ kind: 'cashback' }] }, gbpReturn: 23.5, gbpReturnDisplay: '£23.50' };
  const r = withCard(route, 85.9, avCard); // 85.9 × 1 → 85 Avios, rounded down
  assert.equal(r.cardUnits, 85);
  assert.equal(r.cardGbp, 0.78); // 85 × £0.0092
  assert.equal(r.gbpReturn, 24.28);
  assert.equal(r.gbpReturnDisplay, '£23.50 + 85 Avios');
  assert.equal(cardInclLine(r), 'incl. 85 Avios from your Barclaycard Avios (≈ £0.78 when used on flights)');
});

test('Avios card on a route that already earns Avios: they add up', () => {
  const route = { source: 'auto', strategy: { type: 'stack', layers: [{ kind: 'cashback' }, { kind: 'points' }] }, gbpReturn: 18.13, gbpReturnDisplay: '£15.00 + 340 Avios' };
  assert.equal(withCard(route, 85, avCard).gbpReturnDisplay, '£15.00 + 425 Avios');
  const big = { source: 'auto', strategy: { type: 'points', layers: [{ kind: 'points' }] }, gbpReturn: 322, gbpReturnDisplay: '35,000 Avios' };
  assert.equal(withCard(big, 1000, avCard).gbpReturnDisplay, '36,000 Avios');
});

test('points card: points and £ per point; other programmes never add up', () => {
  const r = withCard(nx, 100, mrCard); // 100 points × £0.005
  assert.equal(r.cardUnits, 100);
  assert.equal(r.cardGbp, 0.5);
  assert.equal(r.gbpReturn, 10.5);
  assert.equal(r.gbpReturnDisplay, '£10.00 + 100 points');
  assert.equal(cardInclLine(r), 'incl. 100 points from your Amex Gold (≈ £0.50)');
  const nectar = { ...nx, gbpReturnDisplay: '600 Nectar pts' };
  assert.equal(withCard(nectar, 100, mrCard).gbpReturnDisplay, '600 Nectar pts + 100 points');
});

test('Avios and points round down; under one earns nothing', () => {
  assert.equal(cardUnits(99.99, avCard), 99);
  assert.equal(cardUnits(0.5, avCard), 0);
  const r = withCard(nx, 0.5, avCard);
  assert.equal(r.cardGbp, 0);
  assert.equal(r.gbpReturnDisplay, '£10.00');
  assert.equal(cardInclLine(r), null);
  assert.equal(addUnitsToDisplay('£3.00–£10.00', 85, 'Avios'), '£3.00–£10.00 + 85 Avios');
  assert.equal(addUnitsToDisplay('600 MR points', 85, 'Avios'), '600 MR points + 85 Avios');
});

test('a cashback card stays in £', () => {
  const r = withCard(nx, 100, card1);
  assert.equal(r.cardUnits, 0);
  assert.equal(r.cardUnitLabel, null);
  assert.equal(r.gbpReturnDisplay, '£11.00');
});
