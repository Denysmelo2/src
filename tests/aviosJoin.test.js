// Avios referral (handover 11/12/2026 e): the Avios route keeps its button
// to the shop's Avios eStore page (that is what credits the Avios) and
// adds "No Avios account yet? Join here first" with the referral link.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/aliasLoader.mjs', import.meta.url);
const { buildStrategySteps } = await import('../src/lib/strategies.js');
const { joinFirst, referralFor, getReferral, MILES_AFFILIATE_LINKS, CARD_AFFILIATE_LINKS } = await import('../src/lib/affiliateLinks.js');

const AVIOS_REF =
  'https://avios.mention-me.com/me/referee/registerko/216557336/882528930/em/618c93a2e26644f98c35cae7f629a05a04c6e29d/ol/cw?epr=1';
const ESTORE = 'https://www.avios.com/en-GB/collect-avios/shopping/retailers/currys/';

test('the new referral links are in the file', () => {
  assert.equal(MILES_AFFILIATE_LINKS.avios, AVIOS_REF);
  assert.equal(CARD_AFFILIATE_LINKS.monzo, 'https://join.monzo.com/c/8tndnvxb');
  assert.equal(CARD_AFFILIATE_LINKS.revolut, 'https://revolut.com/referral/?referral-code=denysfxts!DEC1-26-AR-SAV-H3&geo-redirect');
  assert.equal(getReferral('avios').url, AVIOS_REF);
});

test('Avios route: eStore button and the join-first line', () => {
  const strategy = {
    type: 'points',
    providerName: 'British Airways Avios',
    layers: [{ kind: 'points', platform: 'British Airways Avios', affiliateLink: ESTORE, points: 600, pointUnit: 'Avios' }],
  };
  const [first] = buildStrategySteps(strategy, { name: 'Currys', slug: 'currys', domain: 'currys.co.uk' });
  assert.equal(first.actionUrl, ESTORE); // the button still opens the eStore
  assert.deepEqual(first.referral.join, { url: AVIOS_REF, text: 'No Avios account yet? Join here first' });
  assert.equal(first.referral.code, null);
});

test('join-first only for Avios, and not when the button already is the referral link', () => {
  assert.equal(joinFirst('British Airways Avios', AVIOS_REF), null);
  assert.equal(joinFirst('TopCashback', 'https://www.topcashback.co.uk/'), null);
  assert.equal(joinFirst('Virgin Red', 'https://example.com'), null);
  assert.equal(referralFor('quidco', 'https://quidco.com/').join, undefined);
});

test('a cashback route without a code still has no referral line', () => {
  const strategy = { type: 'cashback', providerName: 'Quidco', layers: [{ kind: 'cashback', platform: 'quidco' }] };
  const [first] = buildStrategySteps(strategy, { name: 'Currys', slug: 'currys' });
  assert.equal(first.referral, undefined);
});
