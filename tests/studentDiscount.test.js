// Student discounts on the site (handover 17/11/2026, task 3).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  studentMath, studentSearchView, bestStudentOffer, studentOffersForStore, studentBadgeText, studentLine,
} from '../src/lib/studentDiscount.js';

test("owner's example: £100, 15% student code, NX 10% on what is paid → £23.50", () => {
  assert.deepEqual(studentMath(100, 15, 10), { paid: 85, saving: 15, other: 8.5, total: 23.5 });
});

test('the same formula with other numbers (the robots read new ones every day)', () => {
  // 10% code + 7% cashback on £60: pay 54, save 6, cashback 3.78 → 9.78
  assert.deepEqual(studentMath(60, 10, 7), { paid: 54, saving: 6, other: 3.78, total: 9.78 });
  // gift card 6.5% on the rest: £100, 10% → pay 90, gift card saves 5.85
  assert.deepEqual(studentMath(100, 10, 6.5), { paid: 90, saving: 10, other: 5.85, total: 15.85 });
  // student code alone
  assert.deepEqual(studentMath(100, 15), { paid: 85, saving: 15, other: 0, total: 15 });
});

test('best of Student Beans and UNiDAYS today, named alone', () => {
  const rows = [
    { platform: 'unidays', discount_pct: '10', channel: 'online', last_verified_at: '2026-11-17' },
    { platform: 'studentbeans', discount_pct: '15', channel: 'online', last_verified_at: '2026-11-17' },
  ];
  const best = bestStudentOffer(rows);
  assert.equal(best.platform, 'studentbeans');
  assert.equal(best.pct, 15);
  assert.equal(studentBadgeText(best), 'Student −15%');
  assert.equal(studentLine(best), '15% student discount on Student Beans');
  assert.deepEqual(studentOffersForStore(rows).map((o) => o.label), ['Student Beans', 'UNiDAYS']);
  assert.equal(studentLine({ ...best, channel: 'instore' }), '15% student discount on Student Beans · in store only');
  assert.equal(bestStudentOffer([]), null);
});

const STORES = [{ id: 'asos' }, { id: 'nx-only' }, { id: 'student-only' }, { id: 'empty' }];
const LIVE = new Set(['asos', 'nx-only']);
const STUDENT = new Map([
  ['asos', { pct: 10 }],
  ['student-only', { pct: 20 }],
]);

test('not a student: a store whose only offer is a student discount is left out; nothing else changes', () => {
  const v = studentSearchView({ stores: STORES, live: LIVE, student: STUDENT, isStudent: false });
  assert.deepEqual(v.stores.map((s) => s.id), ['asos', 'nx-only', 'empty']);
  assert.equal(v.live, LIVE);
});

test('a student: student-only stores stay and count as having an offer', () => {
  const v = studentSearchView({ stores: STORES, live: LIVE, student: STUDENT, isStudent: true });
  assert.deepEqual(v.stores.map((s) => s.id), ['asos', 'nx-only', 'student-only', 'empty']);
  assert.deepEqual([...v.live].sort(), ['asos', 'nx-only', 'student-only']);
});

test('while loading, the lists are left as they are', () => {
  assert.deepEqual(studentSearchView({ stores: STORES, live: null, student: STUDENT, isStudent: false }).stores, STORES);
  assert.deepEqual(studentSearchView({ stores: STORES, live: LIVE, student: null, isStudent: true }).live, LIVE);
});

// Every brand (handover 11/12/2026, src 0056): a general offer is the only
// one used in the maths; any other is shown as it is.
import {
  studentOffersForStore as offersOf, bestStudentOffer as bestOf, studentBadgeOffer, studentBadgeText as badge,
  studentShortText, studentValidUntil, studentTermsLines, studentWhere, studentPlatformLabel,
} from '../src/lib/studentDiscount.js';

const ROW = (extra) => ({ id: Math.random().toString(36).slice(2), platform: 'studentbeans', channel: 'online', ...extra });

test('a non-general offer is never the one used in the maths', () => {
  const rows = [
    ROW({ platform: 'studentbeans', discount_pct: 20, is_general: false, title: '20% off mains' }),
    ROW({ platform: 'unidays', discount_pct: 10, is_general: true, title: '10% Off' }),
  ];
  assert.equal(bestOf(rows).platform, 'unidays');
  assert.equal(bestOf(rows).pct, 10);
  // Only non-general offers: nothing to calculate.
  assert.equal(bestOf([rows[0]]), null);
  // Both are shown, general first.
  assert.deepEqual(offersOf(rows).map((o) => [o.label, o.isGeneral]), [['UNiDAYS', true], ['Student Beans', false]]);
});

test('badges: "Student −20%" for a general offer, the short text for any other', () => {
  assert.equal(badge(studentBadgeOffer([ROW({ discount_pct: 20, is_general: true, title: '20% off food and drink' })])), 'Student −20%');
  assert.equal(badge(studentBadgeOffer([ROW({ discount_pct: 20, is_general: false, title: '20% off mains' })])), 'Student: 20% off mains');
  assert.equal(badge(studentBadgeOffer([ROW({ discount_pct: null, discount_gbp: 5, is_general: false, title: '£5 off over £40' })])), 'Student: £5 off');
  assert.equal(badge(studentBadgeOffer([ROW({ discount_pct: null, is_general: false, title: 'Two Months Free Trial' })])), 'Student: Two Months Free Trial');
  assert.equal(
    studentShortText({ title: 'Up to 30% Off Selected Lines+ an Extra 5% Student Discount', pct: 30 }),
    'Up to 30% Off Selected Lines+…'
  );
});

test('before src 0056 (no is_general column) every row is a general discount, as before', () => {
  const o = offersOf([ROW({ discount_pct: '15' })])[0];
  assert.equal(o.isGeneral, true);
  assert.equal(badge(o), 'Student −15%');
});

test('the full offer: where, how, until when and the terms', () => {
  const o = offersOf([
    ROW({
      discount_pct: 20, is_general: true, title: '20% off food and drink', channel: 'instore',
      conditions: 'Sunday - Thursday', how_to_redeem: 'Show your Student Beans iD in store',
      description: 'Present your Student Beans iD at the checkout.', terms: '20% off total bill.\nMinimum spend £12.',
      ends_at: '2027-01-31T23:59:00Z',
    }),
  ])[0];
  assert.equal(studentWhere(o), 'In store');
  assert.equal(o.conditions, 'Sunday - Thursday');
  assert.equal(o.howToRedeem, 'Show your Student Beans iD in store');
  assert.equal(studentValidUntil(o), 'Valid until 31 Jan 2027');
  assert.deepEqual(studentTermsLines(o), ['20% off total bill.', 'Minimum spend £12.']);
  assert.equal(studentValidUntil({ endsAt: null }), null);
});

test('search: a store with only a non-general student offer is listed for students (Franco Manca)', () => {
  const student = new Map([['franco', studentBadgeOffer([ROW({ discount_pct: 20, is_general: false, title: '20% off mains' })])]]);
  const v = studentSearchView({ stores: [{ id: 'franco' }, { id: 'asos' }], live: new Set(['asos']), student, isStudent: true });
  assert.deepEqual(v.stores.map((s) => s.id), ['franco', 'asos']);
  assert.ok(v.live.has('franco'));
});

// TOTUM (11/12/2026, src 0058): a third student platform, named on the site.
test('TOTUM is named and compared like the other two', () => {
  assert.equal(studentPlatformLabel('totum'), 'TOTUM');
  const rows = [
    ROW({ platform: 'unidays', discount_pct: 10, is_general: true, title: '10% Off' }),
    ROW({ platform: 'totum', discount_pct: 15, is_general: true, title: 'Extra 15% off everything' }),
  ];
  assert.equal(bestOf(rows).platform, 'totum');
});
