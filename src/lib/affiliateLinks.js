/**
 * Affiliate links — your referral URLs per platform.
 *
 * HOW TO EDIT:
 *   Just open this file and paste your link in the right field.
 *   Empty string ('') means "no affiliate link, use the platform's
 *   public site instead". The app will keep working either way.
 *
 * MATCHING:
 *   The lookup is case-insensitive and tries (in order):
 *     1. The platform `code` (e.g. 'TOPCASHBACK')
 *     2. The platform `slug` (e.g. 'topcashback')
 *     3. The platform `name` lowercased (e.g. 'topcashback')
 *
 * If a row in Supabase has its own `affiliate_link` set, that wins
 * over this file. So you can override per-store/per-offer in the DB
 * if you ever want to.
 *
 * Last refresh: 2026-05-17 (Bárbara's full referral set).
 *
 * ONE PLACE (handover "testes reais", 24/11/2026, task 2): the database
 * table `platform` (affiliate_url, referral_code, referral_reward,
 * referral_note; src 0051) wins. This file is only the fallback for a
 * platform the database has nothing for. Links that disagreed with the
 * database (EverUp, Airtime, JamDoughnut) and Rakuten's broken /r/ link
 * were removed from here. Read it all through getReferral().
 */

// ─── Cashback platforms ────────────────────────────────────────────
export const CASHBACK_AFFILIATE_LINKS = {
  topcashback: 'https://www.topcashback.co.uk/ref/denys%20melo',
  quidco: 'https://quidco.com/raf/14425585/',
  cheddar: 'https://get.cheddar.me/app/CPLTBMB',
  // Airtime, EverUp and Rakuten: in the database (platform.affiliate_url).
  shopmium: 'https://www.shopmium.com/uk/referral/u53bu8',
  snoop: 'https://click.snoop.app/M2Tu/zlmka778',
  greenjinn: '', // ⚠️ paste your GreenJinn referral link here (or leave blank)
};

// ─── Gift card / instant cashback platforms ────────────────────────
export const GIFT_CARD_AFFILIATE_LINKS = {
  // JamDoughnut: in the database (platform.affiliate_url, code UFDN).
  // NX Rewards — operated by Webloyalty Intl, NOT National Express
  // (that was an old mistake — fixed in /learn/platforms 2026-05-19).
  // Bárbara: drop your real NX referral code in here when you have it.
  nx_rewards: 'https://www.nxrewards.com/',
  nxrewards: 'https://www.nxrewards.com/',
  'NX Rewards': 'https://www.nxrewards.com/', // canonical platform label
};

// ─── Loyalty / miles programs ──────────────────────────────────────
export const MILES_AFFILIATE_LINKS = {
  // New link, 11/12/2026 (handover 11/12 e). No `platform` row for Avios,
  // so this one is the link the site uses.
  avios: 'https://avios.mention-me.com/me/referee/registerko/216557336/882528930/em/618c93a2e26644f98c35cae7f629a05a04c6e29d/ol/cw?epr=1',
  virgin_points: 'https://virginred.mention-me.com/m/ol/tj5jm-denys-ferreira-goncalves-de-melo',
  virgin_red: 'https://virginred.mention-me.com/m/ol/tj5jm-denys-ferreira-goncalves-de-melo',
  flying_blue: 'https://afklm.tcux.net/Qjo3bM',
  qatar_privilege_club: 'https://qatarpts.pxf.io/DyPzOj',
  qatar: 'https://qatarpts.pxf.io/DyPzOj',
  nectar: '', // Sainsbury's Nectar — no public referral
  clubcard: '', // Tesco Clubcard — no public referral
};

// ─── Cards / banks / fintech ───────────────────────────────────────
export const CARD_AFFILIATE_LINKS = {
  curve: 'https://www.curve.com/join#NVOGMMLD',
  // New links, 11/12/2026 (handover 11/12 e); the database rows
  // (platform.affiliate_url) have the same ones and win.
  revolut: 'https://revolut.com/referral/?referral-code=denysfxts!DEC1-26-AR-SAV-H3&geo-redirect',
  monzo: 'https://join.monzo.com/c/8tndnvxb',
  trading_212: 'https://www.trading212.com/invite/19BZz1hIEi',
  trading212: 'https://www.trading212.com/invite/19BZz1hIEi',
  amex: '', // Amex referrals are per-card and rotate; left empty.
  starling: '',
  chase: '',
  chase_uk: '',
};

// ─── Travel (booking sites) ────────────────────────────────────────
export const TRAVEL_AFFILIATE_LINKS = {
  booking: '',
  expedia: '',
  trivago: '',
  skyscanner: '',
};

// ─── Services / extras (used by strategy library or future features) ─
// These don't match a "platform" row but are kept here so they live
// in one place. Reach them via getServiceAffiliateLink('treatwell').
export const SERVICE_AFFILIATE_LINKS = {
  // Rent rewards (referenced by the Ribbon strategy)
  ribbon_rewards: 'https://www.ribbonrewards.io/?ref=DENYD11D',
  ribbon: 'https://www.ribbonrewards.io/?ref=DENYD11D',
  // Beauty + grooming strategy
  treatwell: 'https://trea.tw/xJuh9D',
  // Creator / SaaS partners
  invideo: 'https://invideo.sjv.io/e17dzX',
  invideo_alt: 'https://invideo.sjv.io/c/6471292/987845/12258',
  capcut: 'https://capcutaffiliateprogram.pxf.io/c/6471292/2107580/22474',
  shopify: 'https://shopify.pxf.io/c/6471292/2974326/13624',
  // Crypto
  gemini: 'https://gemini.sjv.io/c/6471292/3062995/11829',
};

// ─── Combined lookup table (built once, used by the helper) ────────
const ALL_LINKS = {
  ...CASHBACK_AFFILIATE_LINKS,
  ...GIFT_CARD_AFFILIATE_LINKS,
  ...MILES_AFFILIATE_LINKS,
  ...CARD_AFFILIATE_LINKS,
  ...TRAVEL_AFFILIATE_LINKS,
};

/**
 * Normalise a platform identifier so 'TopCashback', 'top-cashback',
 * 'Top Cashback' and 'topcashback' all resolve to the same key.
 */
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Resolve the best affiliate URL for a platform.
 *
 * Pass either a platform object `{ code, slug, name }` or a string.
 * Returns the affiliate URL if known, otherwise an empty string.
 *
 * @example
 *   getAffiliateLink('TopCashback')
 *   getAffiliateLink({ code: 'TOPCASHBACK', slug: 'topcashback' })
 */
export function getAffiliateLink(platform) {
  return getReferral(platform).url;
}

// ─── The database, loaded once per visit (hooks/usePlatformReferrals) ──
// Names that reach this file in other spellings than the platform row's
// code/slug/name (offer rows say 'airtime'; the row is 'airtime-rewards').
const ALIASES = {
  airtime: 'airtime_rewards',
  airtimerewards: 'airtime_rewards',
  nxrewards: 'nx_rewards',
  nx: 'nx_rewards',
  rakuten_uk: 'rakuten',
  curve: 'curve_rewards',
};
const DB = new Map(); // norm key -> { url, code, reward, note }
let dbVersion = 0;

const clean = (v) => {
  const s = String(v ?? '').trim();
  return s || null;
};

/** Load platform rows ({ code, slug, name, affiliate_url, referral_code,
 *  referral_reward, referral_note }) as the source for links and codes. */
export function setPlatformReferrals(rows) {
  DB.clear();
  for (const r of rows || []) {
    const entry = {
      url: clean(r.affiliate_url),
      code: clean(r.referral_code),
      reward: clean(r.referral_reward),
      note: clean(r.referral_note),
    };
    for (const k of [r.code, r.slug, r.name]) {
      const key = norm(k);
      if (key && !DB.has(key)) DB.set(key, entry);
    }
  }
  dbVersion += 1;
}

/** Changes each time the database rows are loaded (for useMemo deps). */
export function referralsVersion() {
  return dbVersion;
}

/**
 * A platform's referral: { url, code, reward, note }. The database row
 * wins; this file only fills a link the database does not have. Pass a
 * platform object `{ code, slug, name }` or a string.
 */
export function getReferral(platform) {
  const empty = { url: '', code: null, reward: null, note: null };
  if (!platform) return empty;
  const candidates =
    typeof platform === 'string' ? [platform] : [platform.code, platform.slug, platform.name].filter(Boolean);
  let db = null;
  let file = '';
  for (const c of candidates) {
    const key = norm(c);
    const k = ALIASES[key] || key;
    db = db || DB.get(k) || DB.get(key) || null;
    file = file || ALL_LINKS[key] || ALL_LINKS[k] || '';
  }
  return {
    url: db?.url || file || '',
    code: db?.code || null,
    reward: db?.reward || null,
    note: db?.note || null,
  };
}

// ─── "No account yet? Join here first" (handover 11/12/2026 e) ────────
// A points programme whose "Open" button goes to its shopping portal (the
// Avios eStore page of the shop, which is what credits the Avios) and not
// to the owner's referral link. The route keeps that button and adds a
// line under it for someone who has no account yet. Keys: the programme
// names as point offers spell them (point_offers.airline), normalised.
//
// 11/12/2026 (owner: "make sure my links are active whenever SnapGain
// sends a user to a cashback platform"): Quidco's offer rows open the
// shop's page on Quidco (quidco.com/merchant/<shop>/), and its gift-card
// shop opens giftcards.quidco.com/giftcards/<brand>: neither carries the
// referral, so they get the line too. TopCashback the same, for when its
// offers come back. JamDoughnut and EverUp rows already open the referral
// link; NX and Rakuten give the referral as a code (ReferralCode shows it).
const JOIN_FIRST = {
  avios: { key: 'avios', name: 'Avios' },
  british_airways_avios: { key: 'avios', name: 'Avios' },
  ba_avios: { key: 'avios', name: 'Avios' },
  quidco: { key: 'quidco', name: 'Quidco' },
  quidco_giftcards: { key: 'quidco', name: 'Quidco' },
  topcashback: { key: 'topcashback', name: 'TopCashback' },
};

/**
 * { url, text } for the "No Avios account yet? Join here first" line, or
 * null: only for the programmes above, only with a referral link, and only
 * when the route's own button does not already open that link.
 */
export function joinFirst(platform, openUrl) {
  const j = JOIN_FIRST[norm(typeof platform === 'string' ? platform : platform?.name || platform?.code)];
  if (!j) return null;
  const url = getReferral(j.key).url;
  if (!url || url === openUrl) return null;
  return { url, name: j.name, text: `No ${j.name} account yet? Join here first` };
}

/** getReferral(platform) plus the join-first line when there is one. */
export function referralFor(platform, openUrl) {
  const r = getReferral(platform);
  const join = joinFirst(platform, openUrl);
  return join ? { ...r, join } : r;
}

/** "Use code DENYD11D when you sign up — you get £25 after your first
 *  rent payment", or null without a code. */
export function referralLine(ref) {
  if (!ref?.code) return null;
  return `Use code ${ref.code} when you sign up${ref.reward ? ` — you get ${ref.reward}` : ''}`;
}

/**
 * Look up a non-platform service (Treatwell, Ribbon, InVideo, etc.).
 * These don't live in the `platform` table so the regular matcher
 * won't find them — call this helper directly from a strategy step
 * or a tool-recommendation card.
 */
export function getServiceAffiliateLink(name) {
  const key = norm(name);
  return SERVICE_AFFILIATE_LINKS[key] || '';
}

/**
 * Resolve the URL we should send the user to when they click "Open"
 * on an offer/deal. Priority:
 *   1. Explicit URL on the row (DB beats config — e.g. TC's affiliate
 *      link stored directly on the offer)
 *   2. Platform-level affiliate link from this file (TC/Quidco ref)
 *   3. Store's homepage from stores.domain (2026-07-05 Bárbara:
 *      "just use the site's home page" — NX Rewards has no per-store
 *      affiliate link, so instead of 404ing we send the user to the
 *      merchant's real site)
 *   4. Fallback URL (internal `/store/:slug`)
 */
export function resolveOpenUrl({ rowUrl, platform, storeDomain, fallback } = {}) {
  if (rowUrl) return rowUrl;
  const aff = getAffiliateLink(platform);
  if (aff) return aff;
  if (storeDomain) {
    const clean = String(storeDomain).replace(/^https?:\/\//, '').replace(/\/$/, '');
    return `https://${clean}/`;
  }
  return fallback || '';
}
