// Referral on every link to a platform (handover 11/12/2026 e, and the
// owner the same day): Avios and Quidco routes keep their button to the
// shop's page on the platform (that is what tracks the purchase) and add
// "No … account yet? Join here first" with the referral link; the others
// open the referral link or give a code.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/aliasLoader.mjs', import.meta.url);
const { buildStrategySteps } = await import('../src/lib/strategies.js');
const { joinFirst, referralFor, getReferral, setPlatformReferrals, MILES_AFFILIATE_LINKS, CARD_AFFILIATE_LINKS } = await import('../src/lib/affiliateLinks.js');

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
  assert.deepEqual(first.referral.join, { url: AVIOS_REF, name: 'Avios', text: 'No Avios account yet? Join here first' });
  assert.equal(first.referral.code, null);
});

test('join-first only where the button opens a shop page, not the referral', () => {
  assert.equal(joinFirst('British Airways Avios', AVIOS_REF), null);
  assert.equal(joinFirst('TopCashback', 'https://www.topcashback.co.uk/ref/denys%20melo'), null);
  assert.equal(joinFirst('Virgin Red', 'https://example.com'), null);
  assert.equal(joinFirst('jamdoughnut', 'https://link.jamdoughnut.com/vv6d/referrals?&deep_link_sub10=UFDN'), null);
  assert.equal(joinFirst('everup', 'https://everup.onelink.me/9lgD/kyk6rcj8'), null);
});

// 11/12/2026, owner: every link to a cashback platform carries the referral.
test('Quidco: the shop page on Quidco gets "Join here first" with the Quidco referral', () => {
  const quidco = joinFirst('quidco', 'https://www.quidco.com/merchant/currys/');
  assert.deepEqual(quidco, { url: 'https://quidco.com/raf/14425585/', name: 'Quidco', text: 'No Quidco account yet? Join here first' });
  // Its gift-card shop is the same Quidco account.
  assert.equal(joinFirst('quidco-giftcards', 'https://giftcards.quidco.com/giftcards/adidas').url, 'https://quidco.com/raf/14425585/');
  const strategy = { type: 'cashback', providerName: 'Quidco', layers: [{ kind: 'cashback', platform: 'quidco', affiliateLink: 'https://www.quidco.com/merchant/currys/' }] };
  const [first] = buildStrategySteps(strategy, { name: 'Currys', slug: 'currys' });
  assert.equal(first.actionUrl, 'https://www.quidco.com/merchant/currys/');
  assert.equal(first.referral.join.url, 'https://quidco.com/raf/14425585/');
});

test('codes from the database: JamDoughnut, EverUp, NX and Rakuten give a code, no join line', () => {
  setPlatformReferrals([
    { code: 'jamdoughnut', slug: 'jamdoughnut', name: 'JamDoughnut', affiliate_url: 'https://app.jamdoughnut.com/UFDN', referral_code: 'UFDN' },
    { code: 'rakuten-uk', slug: 'rakuten-uk', name: 'Rakuten', affiliate_url: 'https://www.rakuten.co.uk/r/DENYSG19?eeid=44749', referral_code: 'DENYSG19' },
  ]);
  const jd = referralFor('jamdoughnut', 'https://link.jamdoughnut.com/vv6d/referrals?&deep_link_sub10=UFDN');
  assert.equal(jd.code, 'UFDN');
  assert.equal(jd.join, undefined);
  const rk = referralFor('rakuten', 'https://www.rakuten.co.uk/shop/currys');
  assert.equal(rk.code, 'DENYSG19');
  assert.equal(rk.join, undefined);
  setPlatformReferrals([]);
});

test('a cashback route without a code still has no referral line', () => {
  const strategy = { type: 'cashback', providerName: 'Quidco', layers: [{ kind: 'cashback', platform: 'quidco' }] };
  const [first] = buildStrategySteps(strategy, { name: 'Currys', slug: 'currys' });
  assert.equal(first.referral, undefined);
});
