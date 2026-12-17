// /admin/rates (handover 17/12/2026c): "Checked, nothing changed" says how
// many rates it re-dates before it does it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/aliasLoader.mjs', import.meta.url);
const { reconfirmMessage } = await import('../src/lib/adminRates.js');

test('the confirmation names the count and asks for all of them to have been looked at', () => {
  const msg = reconfirmMessage(343, 'EverUp');
  assert.match(msg, /^This marks 343 EverUp rates as checked today\. Only do this if you looked at all of them\./);
});

test('one rate is singular', () => {
  assert.match(reconfirmMessage(1, 'Airtime'), /^This marks 1 Airtime rate as checked today\./);
});
