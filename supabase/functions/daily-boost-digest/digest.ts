// The daily email (handover 11/12/2026 (c); owner, 11/12, 13:17): one
// email a day, two sections, each with its own switch.
//   * Your favourite stores: boosts of the last 24 hours first, then every
//     other favourite, each with today's best cashback rate and best
//     gift-card discount (with the platform). No stacks: only the best
//     rate of each kind, so Rakuten or NX can never be paired with a gift
//     card here. A button opens the store page.
//   * Student discounts (is_student only): the student offer of each
//     favourite, then up to 10 student offers new or higher since the last
//     email. The offer as the platform shows it (title, where, until
//     when), no link, no code, no maths.
// Nothing the site hides from non-subscribers is shown: the store pages
// are for subscribers, trials and admins, so others get no email.
// An empty email is never sent.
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

export type CashbackRow = { platform: string; rate: unknown; rate_breakdown?: Array<{ rate: unknown }> | null };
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

/** The best cashback today: highest top rate; its range when it has tiers.
 *  A store in NX's network with no NX row gets NX's 10% (as on the site). */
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
  return { platform: platformLabel(top.platform), rate, text: low != null && low < rate ? `${pct(low)}–${pct(rate)}` : pct(rate) };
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
  student: ReturnType<typeof studentForEmail>;
};

/** Favourites in the email's order: boosted first, then by name. Stores
 *  with nothing to say (no rate, no boost, no student offer) are left out. */
export function orderFavourites(items: FavouriteItem[], showStudent: boolean) {
  return (items || [])
    .filter((f) => f.boosts.length || f.cashback || f.giftCard || (showStudent && f.student))
    .sort((a, b) => Number(b.boosts.length > 0) - Number(a.boosts.length > 0) || a.storeName.localeCompare(b.storeName));
}

export type Recipient = { favourites_on: boolean; student_on: boolean; is_student: boolean; can_see_pro: boolean };

/** What goes in today's email, or why nothing is sent. */
export function planEmail(r: Recipient, favourites: FavouriteItem[], news: ReturnType<typeof studentNews>) {
  if (!r.can_see_pro) return { skip: 'skipped_not_premium' as const };
  const studentOn = r.student_on === true && r.is_student === true;
  const favs = r.favourites_on ? orderFavourites(favourites, false) : [];
  const studentFavs = studentOn ? (favourites || []).filter((f) => f.student) : [];
  const studentNew = studentOn ? news : [];
  if (!favs.length && !studentFavs.length && !studentNew.length) return { skip: 'skipped_empty' as const };
  return { skip: null, favourites: favs, studentFavourites: studentFavs, studentNews: studentNew };
}

const PURPLE = '#7c3aed';

/** The email. `links`: the store page base and the three switch-off
 *  links (signed, no sign-in needed). */
export function renderDailyEmail(opts: {
  userName: string | null;
  favourites: FavouriteItem[];
  studentFavourites: FavouriteItem[];
  studentNews: ReturnType<typeof studentNews>;
  appUrl: string;
  links: { favourites: string; student: string; all: string; settings: string };
}) {
  const { userName, favourites, studentFavourites, studentNews: news, appUrl, links } = opts;
  const boosted = favourites.filter((f) => f.boosts.length).length;
  const hasStudent = studentFavourites.length + news.length > 0;
  const subject = boosted
    ? `${boosted} of your stores got a boost — today's offers`
    : favourites.length
    ? `Today's offers on your ${favourites.length === 1 ? 'favourite store' : `${favourites.length} favourite stores`}`
    : `Today's student discounts`;
  const storeUrl = (slug: string | null, name: string) => (slug ? `${appUrl}/store/${slug}` : `${appUrl}/search?q=${encodeURIComponent(name)}`);

  const favRows = favourites
    .map((f) => {
      const lines = [
        ...f.boosts.map((b) => `<div style="font-size:14px;color:#0f7a3a;line-height:20px;">Boost: ${esc(b)}</div>`),
        f.cashback ? `<div style="font-size:14px;color:#555;line-height:20px;">Best cashback: <strong>${esc(f.cashback.text)}</strong> on ${esc(f.cashback.platform)}</div>` : '',
        f.giftCard ? `<div style="font-size:14px;color:#555;line-height:20px;">Best gift card: <strong>${esc(f.giftCard.text)} off</strong> on ${esc(f.giftCard.platform)}</div>` : '',
      ].join('');
      return `<tr><td style="padding:12px 16px;border-bottom:1px solid #eee;">
        <a href="${esc(storeUrl(f.storeSlug, f.storeName))}" style="color:${PURPLE};text-decoration:none;font-weight:600;font-size:16px;">${esc(f.storeName)}</a>${lines}
        <div style="margin-top:6px;"><a href="${esc(storeUrl(f.storeSlug, f.storeName))}" style="font-size:13px;color:${PURPLE};">See the best route →</a></div>
      </td></tr>`;
    })
    .join('');
  const studentRows = [
    ...studentFavourites.map((f) => ({ name: f.storeName, offer: f.student!, fav: true })),
    ...news.map((x) => ({ name: x.storeName, offer: x.offer, fav: false })),
  ]
    .map(
      (x) => `<tr><td style="padding:10px 16px;border-bottom:1px solid #eee;">
        <div style="font-weight:600;font-size:15px;color:#1a1a1a;">${esc(x.name)}${x.fav ? '' : ' <span style="font-size:11px;color:#0369a1;font-weight:600;">NEW</span>'}</div>
        <div style="font-size:14px;color:#555;line-height:20px;">${esc(studentLine(x.offer))}</div>
      </td></tr>`
    )
    .join('');

  const section = (title: string, intro: string, rows: string, offLink: string, offText: string) => `
    <tr><td style="padding:20px 24px 6px;">
      <h2 style="margin:0;font-size:18px;color:#1a1a1a;">${title}</h2>
      <p style="margin:4px 0 0;color:#666;font-size:13px;line-height:18px;">${intro}</p>
    </td></tr>
    <tr><td><table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rows}</table></td></tr>
    <tr><td style="padding:6px 24px 0;"><a href="${esc(offLink)}" style="font-size:12px;color:#999;text-decoration:underline;">${offText}</a></td></tr>`;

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
      <p style="margin:0;color:#555;font-size:14px;line-height:20px;">Hi${userName ? ` ${esc(userName)}` : ''}, here are today's offers. Rates change every day: open the store page for the best route before you buy.</p>
    </td></tr>
    ${favourites.length ? section('Your favourite stores', 'Boosts of the last 24 hours first, then the best cashback and gift-card rate of each store today.', favRows, links.favourites, 'Turn off favourites emails') : ''}
    ${hasStudent ? section('Student discounts', 'As Student Beans, UNiDAYS and TOTUM show them. Get the code or iD in their app after verifying you’re a student.', studentRows, links.student, 'Turn off student emails') : ''}
    <tr><td align="center" style="padding:24px;">
      <a href="${appUrl}/home" style="display:inline-block;background-color:#7D4DFB;background-image:linear-gradient(90deg,#7D4DFB,#FF3FCE);color:#ffffff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">Open SnapGain</a>
    </td></tr>
    <tr><td style="padding:0 24px 24px;">
      <p style="margin:0;color:#999;font-size:12px;line-height:18px;text-align:center;">
        You’re getting this because you chose the daily email in SnapGain.
        ${favourites.length ? `<a href="${esc(links.favourites)}" style="color:#999;text-decoration:underline;">Turn off favourites emails</a> · ` : ''}${hasStudent ? `<a href="${esc(links.student)}" style="color:#999;text-decoration:underline;">Turn off student emails</a> · ` : ''}<a href="${esc(links.all)}" style="color:#999;text-decoration:underline;">Turn off all emails</a>. No sign-in needed. Or change it in <a href="${esc(links.settings)}" style="color:#999;text-decoration:underline;">Settings</a>, or email support@snapgain.uk.
      </p>
      <p style="margin:8px 0 0;color:#999;font-size:11px;line-height:16px;text-align:center;">
        SnapGain is a trading name of Denys Ferreira Goncalves de Melo, 3 Union Way, Ambrose House, London NW10 6FH, United Kingdom.
      </p>
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;

  const text = [
    `Hi${userName ? ' ' + userName : ''},`,
    '',
    ...(favourites.length
      ? [
          'YOUR FAVOURITE STORES',
          ...favourites.map((f) =>
            [
              `- ${f.storeName}: ${storeUrl(f.storeSlug, f.storeName)}`,
              ...f.boosts.map((b) => `    Boost: ${b}`),
              f.cashback ? `    Best cashback: ${f.cashback.text} on ${f.cashback.platform}` : '',
              f.giftCard ? `    Best gift card: ${f.giftCard.text} off on ${f.giftCard.platform}` : '',
            ]
              .filter(Boolean)
              .join('\n')
          ),
          `Turn off favourites emails: ${links.favourites}`,
          '',
        ]
      : []),
    ...(hasStudent
      ? [
          'STUDENT DISCOUNTS',
          ...studentFavourites.map((f) => `- ${f.storeName}: ${studentLine(f.student!)}`),
          ...news.map((x) => `- NEW ${x.storeName}: ${studentLine(x.offer)}`),
          `Turn off student emails: ${links.student}`,
          '',
        ]
      : []),
    `Turn off all emails: ${links.all} (no sign-in needed), or email support@snapgain.uk.`,
    '',
    'SnapGain is a trading name of Denys Ferreira Goncalves de Melo, 3 Union Way, Ambrose House, London NW10 6FH, United Kingdom.',
  ].join('\n');

  return { subject, html, text };
}
