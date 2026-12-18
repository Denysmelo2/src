// The daily email. One email a day to everyone with it on (src 0066: the
// master switch daily_email_enabled; on unless the person said no).
//
// Versions (owner's rules of 17/12/2026, 11:01; handover
// docs/HANDOVER_CLAUDE_CODE_2026-12-17b-email-conteudo-geral.md):
//   * 'general' (the default, scope 'all'), in this order:
//       1. Your stores: favourites with news (boosts of the last 24 hours
//          first, then today's best cashback and gift-card rate of each, no
//          stacks: only the best rate of each kind);
//       2. Boosted today: today's top boosts on the whole site;
//       3. Paying the most today: the 5 stores with the highest cashback;
//       4. Strategy to try: one playbook strategy a day, in rotation;
//       5. Getting started tip: one a day, counted from the sign-up day;
//       6. Student discounts (students only, switch of its own): each
//          favourite's student offer, then up to 10 offers new or higher
//          since the last email. As the platform shows it: no link, no
//          code, no maths.
//   * 'favourites' (scope 'favourites', chosen in Settings or /alerts):
//     sections 1 and 6 only. With no favourite to show, the general email.
//   * 'free' (not a subscriber, trial or admin): the general email without
//     what the site keeps for subscribers. Stores show their name and rate
//     only: no platform, no route, no gift card; the button goes to the
//     free trial. The strategy shows its name and when it is worth it (the
//     steps are on the site); the tip is in full; no student section.
// An email is skipped only when there is nothing at all to say.
//
// Pure: tests/dailyEmail.test.js runs this file under plain Node.

export const RETIRED_PLATFORMS = ['topcashback', 'topcashback-giftcards'];
// Platforms written by name, not by key.
const LABELS: Record<string, string> = {
  jamdoughnut: 'JamDoughnut',
  everup: 'EverUp',
  cheddar: 'Cheddar',
  quidco: 'Quidco',
  'quidco-giftcards': 'Quidco Gift Cards',
  picodi: 'Picodi',
  rakuten: 'Rakuten',
  avios: 'Avios',
  'british airways avios': 'Avios',
  'nx rewards': 'NX Rewards',
  airtime: 'Airtime',
  studentbeans: 'Student Beans',
  unidays: 'UNiDAYS',
  totum: 'TOTUM',
};
export const platformLabel = (p: string) => LABELS[String(p || '').toLowerCase()] || String(p || '');
const retired = (p: string) => RETIRED_PLATFORMS.includes(String(p || '').toLowerCase());

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? x : null;
};
const round2 = (x: number) => Math.round(x * 100) / 100;
const pct = (x: number) => `${round2(x)}%`;

export function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export type CashbackRow = { platform: string; rate: unknown; rate_breakdown?: Array<{ rate: unknown }> | null; conditions?: string | null };
export type GiftRow = { platform: string; discount_pct: unknown };
export type StudentRow = {
  store_id?: string;
  platform: string;
  discount_pct: unknown;
  discount_gbp?: unknown;
  is_general?: boolean | null;
  title?: string | null;
  channel?: string | null;
  ends_at?: string | null;
  first_seen_at?: string | null;
  previous_discount_pct?: unknown;
  discount_changed_at?: string | null;
};
export type BoostRow = { platform: string; offer_table?: string; event: string; old_rate: unknown; new_rate: unknown };

/** The best cashback today: highest top rate; its range when it has tiers,
 *  "up to" when the platform says so (conditions 'Up to'). A store in NX's
 *  network with no NX row gets NX's 10% (as on the site). */
export function bestCashback(rows: CashbackRow[], inNxNetwork = false) {
  const list = (rows || []).filter((r) => !retired(r.platform) && n(r.rate) != null);
  if (inNxNetwork && !list.some((r) => String(r.platform).toLowerCase() === 'nx rewards')) {
    list.push({ platform: 'NX Rewards', rate: 10 });
  }
  if (!list.length) return null;
  const top = list.reduce((a, b) => (n(b.rate)! > n(a.rate)! ? b : a));
  const tiers = (top.rate_breakdown || []).map((t) => n(t?.rate)).filter((x): x is number => x != null);
  const low = tiers.length > 1 ? Math.min(...tiers) : null;
  const rate = n(top.rate)!;
  const text = low != null && low < rate ? `${pct(low)}–${pct(rate)}` : /^\s*up to/i.test(String(top.conditions || '')) ? `up to ${pct(rate)}` : pct(rate);
  return { platform: platformLabel(top.platform), rate, text };
}

/** The best gift-card discount today. */
export function bestGiftCard(rows: GiftRow[]) {
  const list = (rows || []).filter((r) => !retired(r.platform) && n(r.discount_pct) != null);
  if (!list.length) return null;
  const top = list.reduce((a, b) => (n(b.discount_pct)! > n(a.discount_pct)! ? b : a));
  return { platform: platformLabel(top.platform), pct: n(top.discount_pct)!, text: pct(n(top.discount_pct)!) };
}

/** "Quidco: 4% → 6%", "JamDoughnut: now boosted (8%)". */
export function boostLine(e: BoostRow): string {
  const unit = (v: unknown) => (e.offer_table === 'points' ? `${v} Avios/£` : `${v}%`);
  if (e.event === 'rate_up' && e.old_rate != null && e.new_rate != null) {
    return `${platformLabel(e.platform)}: ${unit(e.old_rate)} → ${unit(e.new_rate)}`;
  }
  if (e.event === 'entered_boost') return `${platformLabel(e.platform)}: now boosted${e.new_rate != null ? ` (${unit(e.new_rate)})` : ''}`;
  return `${platformLabel(e.platform)}: ${e.event}`;
}

/** A student offer as the email shows it: general first, then the best
 *  other one (same order as the site, lib/studentDiscount.js). */
export function studentForEmail(rows: StudentRow[]) {
  const list = (rows || [])
    .map((r) => ({
      platform: platformLabel(r.platform),
      pct: n(r.discount_pct) != null && n(r.discount_pct)! < 100 ? n(r.discount_pct) : null,
      gbp: n(r.discount_gbp),
      isGeneral: r.is_general !== false && n(r.discount_pct) != null,
      title: String(r.title || '').trim() || null,
      channel: r.channel || 'online',
      endsAt: r.ends_at || null,
    }))
    .filter((o) => o.pct != null || o.gbp != null || o.title);
  list.sort(
    (a, b) =>
      Number(b.isGeneral) - Number(a.isGeneral) || (b.pct ?? -1) - (a.pct ?? -1) || (b.gbp ?? -1) - (a.gbp ?? -1)
  );
  return list[0] || null;
}

const WHERE: Record<string, string> = { online: 'online', instore: 'in store', both: 'online and in store' };
/** "20% off food and drink · in store · until 31 Jan 2027 (Student Beans)" */
export function studentLine(o: NonNullable<ReturnType<typeof studentForEmail>>): string {
  const title = o.title || (o.pct != null ? `${pct(o.pct)} student discount` : o.gbp != null ? `£${round2(o.gbp)} off` : 'Student offer');
  const until = o.endsAt && Number.isFinite(Date.parse(o.endsAt))
    ? ` · until ${new Date(o.endsAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' })}`
    : '';
  return `${title} · ${WHERE[o.channel] || 'online'}${until} (${o.platform})`;
}

/**
 * Student offers new or higher since `since` (handover task 5): inserted
 * (first_seen_at) after it, or with a percentage that went up after it.
 * Rows from before 0057 have first_seen_at null and are never new (the
 * 11/12 batch). `skipStoreIds`: favourites, already in the email.
 * Highest first, at most `max`.
 */
export function studentNews(rows: Array<StudentRow & { store_name?: string; store_slug?: string }>, since: string, skipStoreIds: Set<string> = new Set(), max = 10) {
  const s = Date.parse(since);
  const after = (t?: string | null) => !!t && Number.isFinite(Date.parse(t)) && Date.parse(t) > s;
  const byStore = new Map<string, StudentRow & { store_name?: string; store_slug?: string }>();
  for (const r of rows || []) {
    if (!r.store_id || skipStoreIds.has(r.store_id)) continue;
    const isNew = after(r.first_seen_at);
    const wentUp =
      after(r.discount_changed_at) && n(r.discount_pct) != null && (n(r.previous_discount_pct) == null || n(r.discount_pct)! > n(r.previous_discount_pct)!);
    if (!isNew && !wentUp) continue;
    const had = byStore.get(r.store_id);
    if (!had || (n(r.discount_pct) ?? -1) > (n(had.discount_pct) ?? -1)) byStore.set(r.store_id, r);
  }
  return [...byStore.values()]
    .sort((a, b) => (n(b.discount_pct) ?? -1) - (n(a.discount_pct) ?? -1) || String(a.store_name || '').localeCompare(String(b.store_name || '')))
    .slice(0, max)
    .map((r) => ({ storeName: r.store_name || 'Store', storeSlug: r.store_slug || null, offer: studentForEmail([r])! }))
    .filter((x) => x.offer);
}

export type FavouriteItem = {
  storeId?: string;
  storeName: string;
  storeSlug: string | null;
  boosts: string[];
  cashback: ReturnType<typeof bestCashback>;
  giftCard: ReturnType<typeof bestGiftCard>;
  student: ReturnType<typeof studentForEmail> | null;
  /** The rate the free email shows (no platform): set by topBoosts and
   *  payingMost; for a favourite, its best cashback. Never a gift card. */
  headline?: string | null;
};

/** Favourites in the email's order: boosted first, then by name. Stores
 *  with nothing to say (no rate, no boost, no student offer) are left out. */
export function orderFavourites(items: FavouriteItem[], showStudent: boolean) {
  return (items || [])
    .filter((f) => f.boosts.length || f.cashback || f.giftCard || (showStudent && f.student))
    .sort((a, b) => Number(b.boosts.length > 0) - Number(a.boosts.length > 0) || a.storeName.localeCompare(b.storeName));
}

export type TopBoostRow = BoostRow & { store_id?: string; store_name?: string | null; store_slug?: string | null };

/**
 * Today's top boosts on the whole site: one entry per store with its boost
 * lines, the highest new rate first (percentages before Avios per £, which
 * are not comparable), at most `max` stores. Retired platforms and boosts
 * without a rate are left out. Same shape as a favourite, so it renders
 * the same way. `headline`: the highest cashback rate, or else Avios per
 * £1; gift-card boosts never make it (the free email shows no gift card).
 */
export function topBoosts(rows: TopBoostRow[], max = 10): FavouriteItem[] {
  const byStore = new Map<string, { item: FavouriteItem; pct: number; points: number; cash: number }>();
  for (const r of rows || []) {
    if (!r.store_id || retired(r.platform)) continue;
    const v = n(r.new_rate);
    if (v == null) continue;
    if (!byStore.has(r.store_id)) {
      byStore.set(r.store_id, {
        item: { storeId: r.store_id, storeName: r.store_name || 'Store', storeSlug: r.store_slug || null, boosts: [], cashback: null, giftCard: null, student: null },
        pct: 0,
        points: 0,
        cash: 0,
      });
    }
    const s = byStore.get(r.store_id)!;
    const line = boostLine(r);
    if (!s.item.boosts.includes(line)) s.item.boosts.push(line);
    if (r.offer_table === 'points') s.points = Math.max(s.points, v);
    else s.pct = Math.max(s.pct, v);
    if (r.offer_table === 'cashback') s.cash = Math.max(s.cash, v);
  }
  return [...byStore.values()]
    .sort((a, b) => b.pct - a.pct || b.points - a.points || a.item.storeName.localeCompare(b.item.storeName))
    .slice(0, Math.max(0, max))
    .map((s) => ({ ...s.item, headline: s.cash ? pct(s.cash) : s.points ? `${round2(s.points)} Avios per £1` : null }));
}

export type PayingRow = CashbackRow & { store_id?: string; store_name?: string | null; store_slug?: string | null };

/**
 * Paying the most today: the stores with the highest cashback rate on the
 * site (bestCashback of each store), at most `max`. `skipStoreIds`: stores
 * already in "Boosted today". `onlyStoreIds`, when given: the everyday
 * stores (a gift card on sale, featured or someone's favourite), so a VPN
 * or an airport car park paying 70% stays out. Same shape as a favourite;
 * `headline` is the rate the free email shows.
 */
export function payingMost(
  rows: PayingRow[],
  skipStoreIds: Set<string> = new Set(),
  max = 5,
  onlyStoreIds: Set<string> | null = null
): FavouriteItem[] {
  const byStore = new Map<string, PayingRow[]>();
  for (const r of rows || []) {
    if (!r.store_id || skipStoreIds.has(r.store_id) || retired(r.platform) || n(r.rate) == null) continue;
    if (onlyStoreIds && !onlyStoreIds.has(r.store_id)) continue;
    if (!byStore.has(r.store_id)) byStore.set(r.store_id, []);
    byStore.get(r.store_id)!.push(r);
  }
  return [...byStore.entries()]
    .map(([id, list]) => ({ id, first: list[0], cb: bestCashback(list)! }))
    .filter((x) => x.cb)
    .sort((a, b) => b.cb.rate - a.cb.rate || String(a.first.store_name || '').localeCompare(String(b.first.store_name || '')))
    .slice(0, Math.max(0, max))
    .map((x) => ({
      storeId: x.id,
      storeName: x.first.store_name || 'Store',
      storeSlug: x.first.store_slug || null,
      boosts: [],
      cashback: x.cb,
      giftCard: null,
      student: null,
      headline: x.cb.text,
    }));
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Days since 1970-01-01 on the London calendar (NaN for a bad date). */
export function londonDay(t: Date | string | number): number {
  const d = new Date(t);
  if (!Number.isFinite(d.getTime())) return NaN;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return Math.round(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)) / DAY_MS);
}

/** The first sentence of a text, cut at a word near `max` characters. */
export function firstSentence(text: unknown, max = 220): string {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  const m = t.match(/^(.+?[.!?])(?=\s|$)/);
  const s = m ? m[1] : t;
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : cut.length).replace(/[\s,;:–—-]+$/, '')}…`;
}

export type StrategyRow = { slug: string; title: string; description?: string | null; hero_return_label?: string | null };
export type Strategy = { slug: string; title: string; when: string; label: string | null };

/** One playbook strategy a day, in rotation (rows in the playbook's order),
 *  the same for everyone on a given London day. */
export function strategyOfDay(rows: StrategyRow[], now: Date | string | number = new Date()): Strategy | null {
  const list = (rows || []).filter((r) => r && r.slug && r.title);
  if (!list.length) return null;
  const day = londonDay(now);
  const i = Number.isFinite(day) ? ((day % list.length) + list.length) % list.length : 0;
  const r = list[i];
  return { slug: r.slug, title: r.title, when: firstSentence(r.description), label: String(r.hero_return_label || '').trim() || null };
}

export type Tip = { day: number; title: string; body: string; link: string | null };

/** The tip of the day: tip 1 on the day the account was made, then one a
 *  day in order; after the last one, back to the first. */
export function tipOfDay(tips: Tip[], signedUpAt: string | null | undefined, now: Date | string | number = new Date()): Tip | null {
  const list = (tips || []).filter((t) => t && t.title && t.body).sort((a, b) => a.day - b.day);
  if (!list.length) return null;
  const since = signedUpAt ? londonDay(now) - londonDay(signedUpAt) : 0;
  const k = Number.isFinite(since) && since > 0 ? since : 0;
  return list[k % list.length];
}

export type Recipient = { favourites_on: boolean; student_on: boolean; is_student: boolean; can_see_pro: boolean; scope?: string | null };
export type EmailVersion = 'favourites' | 'general' | 'free';
/** What every general email has today, read once per run. */
export type Extras = { top?: FavouriteItem[]; paying?: FavouriteItem[]; strategy?: Strategy | null; tip?: Tip | null };

/** What goes in today's email, or why nothing is sent. */
export function planEmail(r: Recipient, favourites: FavouriteItem[], news: ReturnType<typeof studentNews>, extras: Extras = {}) {
  const top = extras.top || [];
  const paying = extras.paying || [];
  const strategy = extras.strategy || null;
  const tip = extras.tip || null;
  const empty = {
    favourites: [] as FavouriteItem[],
    studentFavourites: [] as FavouriteItem[],
    studentNews: [] as ReturnType<typeof studentNews>,
    top: [] as FavouriteItem[],
    paying: [] as FavouriteItem[],
    strategy: null as Strategy | null,
    tip: null as Tip | null,
  };
  const onlyFavourites = r.scope === 'favourites';
  const nothing = (p: typeof empty) =>
    !p.favourites.length && !p.studentFavourites.length && !p.studentNews.length && !p.top.length && !p.paying.length && !p.strategy && !p.tip;

  if (!r.can_see_pro) {
    // No student section: the student offers are on the store pages,
    // which are for subscribers. Stores show a rate, never a gift card.
    const favs = r.favourites_on
      ? orderFavourites(favourites, false)
          .map((f) => ({ ...f, headline: f.cashback ? f.cashback.text : null }))
          .filter((f) => f.headline || f.boosts.length)
      : [];
    const p =
      onlyFavourites && favs.length
        ? { ...empty, favourites: favs }
        : { ...empty, favourites: favs, top: top.filter((t) => t.headline), paying: paying.filter((t) => t.headline), strategy, tip };
    if (nothing(p)) return { skip: 'skipped_empty' as const, version: null, ...empty };
    return { skip: null, version: 'free' as EmailVersion, ...p };
  }

  const studentOn = r.student_on === true && r.is_student === true;
  const favs = r.favourites_on ? orderFavourites(favourites, false) : [];
  const studentFavourites = studentOn ? (favourites || []).filter((f) => f.student) : [];
  const studentNew = studentOn ? news || [] : [];
  // "Only my favourite stores" holds while there is a favourite to show;
  // without one, the general email (owner's rule 4).
  if (onlyFavourites && favs.length) {
    return { skip: null, version: 'favourites' as EmailVersion, ...empty, favourites: favs, studentFavourites, studentNews: studentNew };
  }
  const p = { ...empty, favourites: favs, studentFavourites, studentNews: studentNew, top, paying, strategy, tip };
  if (nothing(p)) return { skip: 'skipped_empty' as const, version: null, ...empty };
  return { skip: null, version: 'general' as EmailVersion, ...p };
}

const PURPLE = '#7c3aed';

/** The email. `links`: the switch-off links (signed, no sign-in needed)
 *  and Settings. `version` (planEmail) picks what it says. */
export function renderDailyEmail(opts: {
  userName: string | null;
  version?: EmailVersion | null;
  favourites?: FavouriteItem[];
  studentFavourites?: FavouriteItem[];
  studentNews?: ReturnType<typeof studentNews>;
  top?: FavouriteItem[];
  paying?: FavouriteItem[];
  strategy?: Strategy | null;
  tip?: Tip | null;
  appUrl: string;
  links: { all: string; student: string; settings: string; favourites?: string };
}) {
  const { userName, appUrl, links } = opts;
  const version: EmailVersion = opts.version || 'general';
  const free = version === 'free';
  const general = version !== 'favourites';
  const favourites = opts.favourites || [];
  // Student offers are Pro content; the favourites version has no site-wide sections.
  const studentFavourites = free ? [] : opts.studentFavourites || [];
  const news = free ? [] : opts.studentNews || [];
  const top = general ? opts.top || [] : [];
  const paying = general ? opts.paying || [] : [];
  const strategy = general ? opts.strategy || null : null;
  const tip = general ? opts.tip || null : null;
  const hasStudent = studentFavourites.length + news.length > 0;

  const hi = `Hi${userName ? ` ${esc(userName)}` : ''}`;
  const hiText = `Hi${userName ? ' ' + userName : ''}`;
  const pricing = `${appUrl}/pricing`;
  const storeUrl = (slug: string | null, name: string) => (slug ? `${appUrl}/store/${slug}` : `${appUrl}/search?q=${encodeURIComponent(name)}`);
  const pageUrl = (link: string | null) => (link && link.startsWith('/') ? `${appUrl}${link}` : null);
  const strategyUrl = (s: Strategy) => (free ? pricing : `${appUrl}/playbook#${encodeURIComponent(s.slug)}`);
  const andMore = (list: FavouriteItem[]) => (list.length > 1 ? ` and ${list.length - 1} more` : '');
  /** The free email's rate: "12% cashback", "8 Avios per £1". */
  const rateText = (h: string) => (/avios/i.test(h) ? h : `${h} cashback`);

  const boosted = favourites.filter((f) => f.boosts.length).length;
  const subject =
    boosted
      ? free
        ? `${boosted} of your favourite stores got a boost today`
        : `${boosted} of your stores got a boost — today's offers`
      : version === 'favourites'
      ? favourites.length
        ? `Today's offers on your ${favourites.length === 1 ? 'favourite store' : `${favourites.length} favourite stores`}`
        : `Today's student discounts`
      : top.length
      ? `Boosted today: ${top[0].storeName}${andMore(top)}`
      : paying.length
      ? `Paying the most today: ${paying[0].storeName}${andMore(paying)}`
      : favourites.length
      ? `Today's rates on your favourite stores`
      : tip
      ? `Today's tip: ${tip.title}`
      : strategy
      ? `Strategy to try: ${strategy.title}`
      : `Today's student discounts`;
  const intro = free
    ? `${hi}, here's what's worth knowing on SnapGain today. Start your free trial to see the platform and the best route for each store.`
    : `${hi}, here's what's worth knowing on SnapGain today. Rates change every day: open the store page for the best route before you buy.`;

  const row = (inner: string) => `<tr><td style="padding:12px 16px;border-bottom:1px solid #eee;">${inner}</td></tr>`;
  const link = (href: string, label: string) => `<a href="${esc(href)}" style="font-size:13px;color:${PURPLE};">${label}</a>`;
  const BOOSTED = '<span style="font-size:11px;color:#0f7a3a;font-weight:600;"> BOOSTED TODAY</span>';

  // A subscriber's store: its boosts, best cashback and gift card, with the platform.
  const storeRows = (list: FavouriteItem[]) =>
    list
      .map((f) =>
        row(`<a href="${esc(storeUrl(f.storeSlug, f.storeName))}" style="color:${PURPLE};text-decoration:none;font-weight:600;font-size:16px;">${esc(f.storeName)}</a>${[
          ...f.boosts.map((b) => `<div style="font-size:14px;color:#0f7a3a;line-height:20px;">Boost: ${esc(b)}</div>`),
          f.cashback ? `<div style="font-size:14px;color:#555;line-height:20px;">Best cashback: <strong>${esc(f.cashback.text)}</strong> on ${esc(f.cashback.platform)}</div>` : '',
          f.giftCard ? `<div style="font-size:14px;color:#555;line-height:20px;">Best gift card: <strong>${esc(f.giftCard.text)} off</strong> on ${esc(f.giftCard.platform)}</div>` : '',
        ].join('')}
        <div style="margin-top:6px;">${link(storeUrl(f.storeSlug, f.storeName), 'See the best route →')}</div>`)
      )
      .join('');
  // The free email's store: name and rate only; the route is for subscribers.
  const freeRows = (list: FavouriteItem[]) =>
    list
      .map((f) =>
        row(`<span style="font-weight:600;font-size:15px;color:#1a1a1a;">${esc(f.storeName)}</span>${f.boosts.length ? BOOSTED : ''}
        ${f.headline ? `<div style="font-size:14px;color:#555;line-height:20px;"><strong>${esc(rateText(f.headline))}</strong></div>` : ''}
        <div style="margin-top:6px;">${link(pricing, 'See the best route →')}</div>`)
      )
      .join('');
  const stores = free ? freeRows : storeRows;
  const studentRows = [
    ...studentFavourites.map((f) => ({ name: f.storeName, offer: f.student!, fav: true })),
    ...news.map((x) => ({ name: x.storeName, offer: x.offer, fav: false })),
  ]
    .map((x) =>
      row(`<div style="font-weight:600;font-size:15px;color:#1a1a1a;">${esc(x.name)}${x.fav ? '' : ' <span style="font-size:11px;color:#0369a1;font-weight:600;">NEW</span>'}</div>
        <div style="font-size:14px;color:#555;line-height:20px;">${esc(studentLine(x.offer))}</div>`)
    )
    .join('');
  const strategyRow = strategy
    ? row(`<div style="font-weight:600;font-size:16px;color:#1a1a1a;">${esc(strategy.title)}</div>
        ${strategy.when ? `<div style="font-size:14px;color:#555;line-height:20px;">${esc(strategy.when)}</div>` : ''}
        ${!free && strategy.label ? `<div style="font-size:14px;color:#0f7a3a;line-height:20px;">${esc(strategy.label)}</div>` : ''}
        <div style="margin-top:6px;">${link(strategyUrl(strategy), free ? 'See the steps with a free trial →' : 'See the steps →')}</div>`)
    : '';
  const tipRow = tip
    ? row(`<div style="font-weight:600;font-size:16px;color:#1a1a1a;">${esc(tip.title)}</div>
        <div style="font-size:14px;color:#555;line-height:20px;">${esc(tip.body)}</div>
        ${pageUrl(tip.link) ? `<div style="margin-top:6px;">${link(pageUrl(tip.link)!, 'Learn more →')}</div>` : ''}`)
    : '';

  const section = (title: string, sub: string, rows: string, off?: { href: string; text: string }) => `
    <tr><td style="padding:20px 24px 6px;">
      <h2 style="margin:0;font-size:18px;color:#1a1a1a;">${title}</h2>
      ${sub ? `<p style="margin:4px 0 0;color:#666;font-size:13px;line-height:18px;">${sub}</p>` : ''}
    </td></tr>
    <tr><td><table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rows}</table></td></tr>
    ${off ? `<tr><td style="padding:6px 24px 0;"><a href="${esc(off.href)}" style="font-size:12px;color:#999;text-decoration:underline;">${off.text}</a></td></tr>` : ''}`;
  const routeNote = free ? ' Subscribers see the platform and the best route.' : '';

  const body = [
    favourites.length
      ? section(
          'Your stores',
          free ? `Your favourite stores and today's best cashback rate.${routeNote}` : 'Boosts of the last 24 hours first, then the best cashback and gift-card rate of each store today.',
          stores(favourites)
        )
      : '',
    top.length ? section('Boosted today', `The biggest boosts on SnapGain in the last 24 hours.${routeNote}`, stores(top)) : '',
    paying.length ? section('Paying the most today', `The highest cashback rates on SnapGain today.${routeNote}`, stores(paying)) : '',
    strategy ? section('Strategy to try', 'One of the playbook’s strategies, and when it’s worth it.', strategyRow) : '',
    tip ? section('Getting started tip', 'One a day: from your first cashback to your first Avios flight.', tipRow) : '',
    hasStudent
      ? section('Student discounts', 'As Student Beans, UNiDAYS and TOTUM show them. Get the code or iD in their app after verifying you’re a student.', studentRows, {
          href: links.student,
          text: 'Turn off student emails',
        })
      : '',
  ].join('');
  const button = free
    ? `<a href="${pricing}" style="display:inline-block;background-color:#7D4DFB;background-image:linear-gradient(90deg,#7D4DFB,#FF3FCE);color:#ffffff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">Start your free trial</a>
      <p style="margin:10px 0 0;color:#666;font-size:13px;line-height:18px;">Start your free trial or upgrade to see the best route for each store.</p>`
    : `<a href="${appUrl}/home" style="display:inline-block;background-color:#7D4DFB;background-image:linear-gradient(90deg,#7D4DFB,#FF3FCE);color:#ffffff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">Open SnapGain</a>`;
  const footLink = (href: string, text: string) => `<a href="${esc(href)}" style="color:#999;text-decoration:underline;">${text}</a>`;

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f7f7f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f7f7f8;padding:24px 0;">
<tr><td align="center">
  <table role="presentation" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;">
    <tr><td align="center" style="padding:24px 24px 4px;">
      <a href="${appUrl}" style="text-decoration:none;"><img src="https://snapgain.uk/email/snapgain-logo-email.png" width="150" alt="SnapGain" style="display:block;width:150px;max-width:55%;height:auto;border:0;"></a>
    </td></tr>
    <tr><td style="padding:16px 24px 0;">
      <h1 style="margin:0 0 8px;font-size:22px;color:#1a1a1a;">${esc(subject)}</h1>
      <p style="margin:0;color:#555;font-size:14px;line-height:20px;">${intro}</p>
    </td></tr>
    ${body}
    <tr><td align="center" style="padding:24px;">
      ${button}
    </td></tr>
    <tr><td style="padding:0 24px 24px;">
      <p style="margin:0;color:#999;font-size:12px;line-height:18px;text-align:center;">
        You’re getting this because the daily email is on in your SnapGain account. To get only your favourite stores, change it in ${footLink(links.settings, 'Settings')}.
        ${hasStudent ? `${footLink(links.student, 'Turn off student emails')} · ` : ''}${footLink(links.all, 'Turn off all emails')}. No sign-in needed. Or email support@snapgain.uk.
      </p>
      <p style="margin:8px 0 0;color:#999;font-size:11px;line-height:16px;text-align:center;">
        SnapGain is a trading name of Denys Ferreira Goncalves de Melo, 3 Union Way, Ambrose House, London NW10 6FH, United Kingdom.
      </p>
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;

  const storeText = (list: FavouriteItem[]) =>
    list.map((f) =>
      free
        ? [`- ${f.storeName}${f.boosts.length ? ' (boosted today)' : ''}${f.headline ? `: ${rateText(f.headline)}` : ''}`].join('')
        : [
            `- ${f.storeName}: ${storeUrl(f.storeSlug, f.storeName)}`,
            ...f.boosts.map((b) => `    Boost: ${b}`),
            f.cashback ? `    Best cashback: ${f.cashback.text} on ${f.cashback.platform}` : '',
            f.giftCard ? `    Best gift card: ${f.giftCard.text} off on ${f.giftCard.platform}` : '',
          ]
            .filter(Boolean)
            .join('\n')
    );
  const block = (title: string, lines: string[]) => [title, ...lines, ''];
  const bodyText = [
    ...(favourites.length ? block('YOUR STORES', storeText(favourites)) : []),
    ...(top.length ? block('BOOSTED TODAY', storeText(top)) : []),
    ...(paying.length ? block('PAYING THE MOST TODAY', storeText(paying)) : []),
    ...(free && (favourites.length || top.length || paying.length) ? [`See the best route for each store with a free trial: ${pricing}`, ''] : []),
    ...(strategy
      ? block('STRATEGY TO TRY', [
          strategy.title,
          ...(strategy.when ? [strategy.when] : []),
          ...(!free && strategy.label ? [strategy.label] : []),
          `See the steps: ${strategyUrl(strategy)}`,
        ])
      : []),
    ...(tip ? block('GETTING STARTED TIP', [tip.title, tip.body, ...(pageUrl(tip.link) ? [`Learn more: ${pageUrl(tip.link)}`] : [])]) : []),
    ...(hasStudent
      ? block('STUDENT DISCOUNTS', [
          ...studentFavourites.map((f) => `- ${f.storeName}: ${studentLine(f.student!)}`),
          ...news.map((x) => `- NEW ${x.storeName}: ${studentLine(x.offer)}`),
          `Turn off student emails: ${links.student}`,
        ])
      : []),
  ];
  const text = [
    `${hiText},`,
    '',
    ...bodyText,
    `To get only your favourite stores, change it in Settings: ${links.settings}`,
    `Turn off all emails: ${links.all} (no sign-in needed), or email support@snapgain.uk.`,
    '',
    'SnapGain is a trading name of Denys Ferreira Goncalves de Melo, 3 Union Way, Ambrose House, London NW10 6FH, United Kingdom.',
  ].join('\n');

  return { subject, html, text };
}
