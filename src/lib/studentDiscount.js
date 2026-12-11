// studentDiscount — student discounts (Student Beans, UNiDAYS, TOTUM) on the site.
// Handover 17/11/2026 (descontos de estudante), task 3.
//
// The robots (snapgain-scraper#60) write one row per store and platform to
// public.student_offers (src 0045) with today's general student discount.
// Only a user with user_profiles.is_student sees any of it. Same rules as
// every other offer: active, verified in the last 30 days
// (hiddenBeforeIso), never a typed number. No link and no code: the
// student gets the code in the platform's app after verifying.
//
// Every brand since 11/12/2026 (src 0056; handover
// docs/HANDOVER_CLAUDE_CODE_2026-12-11-estudantes-todas-as-lojas.md): a
// row is either the general discount (is_general: N% on the whole order,
// the only kind ever used in a calculation) or another offer shown as
// information only ("20% off mains", "£5 off over £40", "Two Months Free
// Trial"). Owner's rule (11/12, 02:14): a store with a student offer and
// no cashback gets no calculation, only the full offer; a non-general
// offer is never in a calculation either.
//
// Pure functions, no imports from '@/': tests/studentDiscount.test.js runs
// them under plain Node.

export const STUDENT_PLATFORM_LABEL = { studentbeans: 'Student Beans', unidays: 'UNiDAYS', totum: 'TOTUM' };

export const STUDENT_WARNING =
  "Some stores don't pay cashback when a discount code is used — check the store's terms on the cashback site.";

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 100 ? n : null;
};
const round2 = (n) => Math.round(n * 100) / 100;
export const pctText = (n) => `${round2(Number(n))}%`;

export function studentPlatformLabel(p) {
  return STUDENT_PLATFORM_LABEL[String(p || '').toLowerCase()] || String(p || '');
}

const text = (v) => {
  const t = String(v ?? '').trim();
  return t || null;
};
const gbpNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** One student_offers row as the site uses it. Before 0056 the extra
 *  columns are missing: every row then is a general discount. */
export function studentOffer(r) {
  const pct = num(r.discount_pct);
  return {
    platform: String(r.platform || '').toLowerCase(),
    label: studentPlatformLabel(r.platform),
    pct,
    gbp: gbpNum(r.discount_gbp),
    // A general offer always has its percentage (0056 check).
    isGeneral: r.is_general !== false && pct != null,
    channel: r.channel || 'online',
    title: text(r.title),
    conditions: text(r.conditions),
    description: text(r.description),
    terms: text(r.terms),
    howToRedeem: text(r.how_to_redeem),
    endsAt: r.ends_at || null,
    lastVerifiedAt: r.last_verified_at || null,
    offerId: r.id || null,
  };
}

/**
 * Today's offers for one store, both platforms, to show: general ones
 * first (highest first), then the others (highest % first, then £).
 * Rows must already be active and fresh (the query does that).
 */
export function studentOffersForStore(rows) {
  return (rows || [])
    .map(studentOffer)
    .filter((o) => o.platform && (o.pct != null || o.gbp != null || o.title))
    .sort(
      (a, b) =>
        Number(b.isGeneral) - Number(a.isGeneral) ||
        (b.pct ?? -1) - (a.pct ?? -1) ||
        (b.gbp ?? -1) - (a.gbp ?? -1) ||
        a.label.localeCompare(b.label)
    );
}

/** The best GENERAL offer of the two platforms today, or null: the only
 *  one a calculation may use. */
export function bestStudentOffer(rows) {
  return studentOffersForStore(rows).find((o) => o.isGeneral) || null;
}

/** The offer a badge shows: the best general one, else the best other. */
export function studentBadgeOffer(rows) {
  return studentOffersForStore(rows)[0] || null;
}

const SHORT = 30;
/** "20% off mains"; "£5 off"; a long title cut at a word. */
export function studentShortText(o) {
  if (!o) return null;
  if (o.pct == null && o.gbp != null) return `£${round2(o.gbp)} off`;
  const t = o.title || (o.pct != null ? `${pctText(o.pct)} off` : '');
  if (t.length <= SHORT) return t;
  const cut = t.slice(0, SHORT);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 12 ? cut.lastIndexOf(' ') : SHORT).trim()}…`;
}

/** "Student −15%" for a general offer; "Student: 20% off mains" or
 *  "Student: £5 off" for any other. */
export function studentBadgeText(o) {
  if (!o) return null;
  if (o.isGeneral) return `Student −${pctText(o.pct)}`;
  return `Student: ${studentShortText(o)}`;
}

const WHERE = { instore: 'In store', online: 'Online', both: 'Online and in store' };
/** Where the offer works: "Online", "In store", "Online and in store". */
export const studentWhere = (o) => WHERE[o?.channel] || 'Online';

/** "15% student discount on Student Beans" (+ " · in store only"); for a
 *  non-general offer, its title: "20% off mains on Student Beans". */
export function studentLine(o) {
  if (!o) return null;
  const where = o.channel === 'instore' ? ' · in store only' : o.channel === 'both' ? ' · online and in store' : '';
  if (!o.isGeneral) return `${o.title || studentShortText(o)} on ${o.label}${where}`;
  return `${pctText(o.pct)} student discount on ${o.label}${where}`;
}

/** "Valid until 31 Jan 2027", or null. */
export function studentValidUntil(o) {
  const t = Date.parse(o?.endsAt || '');
  if (!Number.isFinite(t)) return null;
  return `Valid until ${new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' })}`;
}

/** The terms as lines, for "See terms". */
export const studentTermsLines = (o) =>
  String(o?.terms || '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * Search lists. `live`: Set of store ids with a live non-student offer
 * (useLiveStoreIds), or null while loading. `student`: Map storeId → best
 * student offer, or null while loading.
 *   * not a student: stores whose only live offer is a student discount
 *     are left out (the student robots create stores; a non-student would
 *     see them as empty), and nothing else changes;
 *   * a student: stores with a student discount count as "with offers".
 * Returns { stores, live }.
 */
export function studentSearchView({ stores, live, student, isStudent }) {
  const list = Array.isArray(stores) ? stores : [];
  if (!(student instanceof Map) || student.size === 0) return { stores: list, live };
  if (!isStudent) {
    if (!(live instanceof Set)) return { stores: list, live };
    return { stores: list.filter((s) => live.has(s.id) || !student.has(s.id)), live };
  }
  if (!(live instanceof Set)) return { stores: list, live };
  return { stores: list, live: new Set([...live, ...student.keys()]) };
}

/**
 * The £ of a student route on a purchase of `amount`.
 *   d = student discount, c = cashback/points rate (as a fraction of the
 *   amount paid), g = gift-card discount:
 *   pay A × (1 − d);  saving = A × d;  cashback on what is paid = A × (1 − d) × c.
 * Owner's example: £100, 15% off and NX 10% → £15 + £8.50 = £23.50.
 */
export function studentMath(amount, discountPct, otherPct = 0) {
  const A = Number(amount) || 0;
  const d = (Number(discountPct) || 0) / 100;
  const paid = round2(A * (1 - d));
  const saving = round2(A * d);
  const other = round2(paid * ((Number(otherPct) || 0) / 100));
  return { paid, saving, other, total: round2(saving + other) };
}
