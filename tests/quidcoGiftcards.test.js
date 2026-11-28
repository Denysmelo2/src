// The Quidco gift-card shop back in the comparison (owner, 28/11/2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { platformLabel } from '../src/lib/platformNames.js';
import { liveStepKind } from '../src/lib/curatedReturn.js';

test('Quidco gift cards have their own name, not "Quidco-giftcards"', () => {
  assert.equal(platformLabel('quidco-giftcards'), 'Quidco Gift Cards');
  assert.equal(platformLabel('quidco'), 'Quidco');
});

test('a curated step on Quidco gift cards follows today\'s gift-card rate', () => {
  assert.equal(liveStepKind({ platform_slug: 'quidco-giftcards', earn_pct: 5 }), 'gift_card');
  assert.equal(liveStepKind({ platform_slug: 'quidco', earn_pct: 5 }), 'cashback');
});
