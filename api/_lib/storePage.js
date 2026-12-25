// The public store page, /cashback/:slug, as complete HTML for Google
// (handover docs/HANDOVER_CLAUDE_CODE_2026-12-25-paginas-de-loja.md).
// api/cashback.js asks the public-best-route Edge Function for the page's
// data (lib/publicStorePage.js) and sends what this file builds.
//
// What the page may show is what the search with no login shows (owner,
// 25/12/2026): the 3rd best route, the 2 better ones only as locked cards,
// never NX, and no number of a locked route anywhere: text, title,
// description, structured data or chart. The data never holds one, and
// renderStorePage() refuses a page that names NX.
//
// No inline script: the site's Content-Security-Policy allows scripts from
// 'self' only, so GA4 runs from /store-page.js. Inline styles are allowed.
// Plain Node, no imports: Vercel bundles api/ on its own.

export const SITE = 'https://snapgain.uk';
export const EXAMPLE_GBP = 50;
const PURPLE = '#7c3aed';
const NX_TEXT = /\bnx\b|nx[\s_-]*rewards/i;

/** Text safe inside HTML text and attribute values. */
export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 3 -> "3rd", 4 -> "4th", 11 -> "11th". */
export function ordinal(n) {
  const k = Math.trunc(Number(n));
  if (!Number.isFinite(k) || k < 1) return '';
  const teen = k % 100 >= 11 && k % 100 <= 13;
  return `${k}${teen ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[k % 10] || 'th'}`;
}

/** "25 December 2026" in London time, or '' for no date. */
export function formatDate(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });
}

/** "25 Dec" for the chart's axis. */
function shortDate(day) {
  const t = Date.parse(`${day}T12:00:00Z`);
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/London' });
}

export const pageUrl = (slug) => `${SITE}/cashback/${slug}`;
export const signupHref = (slug) => `/auth/signup?from=cashback_${slug}`;

/** <title>: no rate in it (owner, 25/12/2026). */
export function pageTitle(name) {
  return `${name} cashback today: best way to save | SnapGain`;
}

/** <meta name="description">: no rate in it either. */
export function pageDescription(name) {
  return `Compare cashback, gift-card discounts and Avios at ${name}. See today's routes and unlock the best ones free.`;
}

const trim = (n) => String(Math.round(Number(n) * 100) / 100);
const rateText = (rate, unit, label) => (unit === 'points' ? `${trim(rate)} ${label || 'points'} per £1` : `${trim(rate)}%`);

/** The steps of the route shown, as one phrase: "JamDoughnut gift card, then EverUp". */
function stepsPhrase(steps) {
  const list = (steps || []).filter(Boolean);
  if (list.length <= 1) return list[0] || '';
  return `${list.slice(0, -1).join(', ')}, then ${list[list.length - 1]}`;
}

/**
 * The questions and answers on the page and in the FAQPage data, made from
 * the data only. The route shown may be named with its £ and %; a locked
 * route never is: only how many there are.
 */
export function faqItems(page) {
  const name = page.store.name;
  const locked = Number(page.locked) || 0;
  const better = locked === 1 ? 'route that pays' : `${locked} routes that pay`;
  const r = page.route;
  const items = [];

  items.push({
    q: `How do I get cashback at ${name}?`,
    a: r
      ? `SnapGain compares cashback sites, gift-card discounts and Avios at ${name} every day and ranks every way to pay. Today the ${ordinal(page.rank)} best route is ${stepsPhrase(r.steps)}: ${r.display} on a £${EXAMPLE_GBP} order. A free account shows the ${better} more.`
      : `SnapGain compares cashback sites, gift-card discounts and Avios at ${name} every day and ranks every way to pay. A free account shows today's routes at ${name}.`,
  });

  items.push({
    q: `Can I combine a gift card with cashback at ${name}?`,
    a: `Only when the cashback site allows it. Quidco, Rakuten and the Avios eStore don't pay on orders paid with a gift card, and Picodi codes don't stack with one, so SnapGain never adds those together. When a gift card and cashback can be combined at ${name}, the route shows both steps in order.`,
  });

  items.push({
    q: `Is there a student discount at ${name}?`,
    a: page.student
      ? `Yes, there is a student discount at ${name} today. Students can see it in their free SnapGain account.`
      : `We haven't found a student discount at ${name} today. We check every day.`,
  });

  const n = Number(page.changes90) || 0;
  items.push({
    q: `How often do ${name} cashback rates change?`,
    a: `${changesSentence(name, n)} That counts every site we track at ${name}. We check them every day.`,
  });

  items.push({
    q: 'Is SnapGain free?',
    a: `Yes. A free account in 30 seconds shows every route at ${name}, the best ones included. No card needed.`,
  });
  return items;
}

/** The structured data: BreadcrumbList and FAQPage only (no Offer, Product or rating). */
export function jsonLd(page, faqs = faqItems(page)) {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'Cashback', item: `${SITE}/#popular-stores` },
        { '@type': 'ListItem', position: 3, name: page.store.name, item: pageUrl(page.store.slug) },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    },
  ];
}

/** JSON inside <script type="application/ld+json">: no "</script>" can close it early. */
function ldScript(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

/**
 * The rate history of the shown route's platform as an SVG drawn on the
 * server: a step line (a rate holds until it changes), the lowest and
 * highest rate on the left, the first and last day below. '' with fewer
 * than 2 days.
 */
export function historySvg(history, { unit = 'pct', label = '', storeName = '' } = {}) {
  const pts = (history || []).filter((h) => h && Number.isFinite(Number(h.rate)));
  if (pts.length < 2) return '';
  const W = 640;
  const H = 180;
  const PAD = 8; // room for the line's width and the end dot
  const rates = pts.map((p) => Number(p.rate));
  const minR = Math.min(...rates);
  const maxR = Math.max(...rates);
  let lo = minR;
  let hi = maxR;
  if (hi === lo) {
    hi += 1;
    lo = Math.max(0, lo - 1);
  }
  const x = (i) => PAD + ((W - 2 * PAD) * i) / (pts.length - 1);
  const y = (v) => PAD + (H - 2 * PAD) * (1 - (v - lo) / (hi - lo));
  let d = `M${x(0).toFixed(1)},${y(rates[0]).toFixed(1)}`;
  for (let i = 1; i < pts.length; i += 1) {
    d += ` H${x(i).toFixed(1)} V${y(rates[i]).toFixed(1)}`;
  }
  const first = pts[0];
  const last = pts[pts.length - 1];
  const now = rates[rates.length - 1];
  const aria = `${label} rate at ${storeName} from ${shortDate(first.day)} to ${shortDate(last.day)}: between ${rateText(minR, unit, label)} and ${rateText(maxR, unit, label)}, ${rateText(now, unit, label)} today.`;
  const axis = (v) => (unit === 'points' ? trim(v) : `${trim(v)}%`);
  const at = (v) => `${((y(v) / H) * 100).toFixed(1)}%`;
  return `<div class="chartbox">
<span class="ax" style="top:${at(hi)}" aria-hidden="true">${esc(axis(hi))}</span>
<span class="ax" style="top:${at(lo)}" aria-hidden="true">${esc(axis(lo))}</span>
<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}" xmlns="http://www.w3.org/2000/svg">
<line x1="0" y1="${y(hi).toFixed(1)}" x2="${W}" y2="${y(hi).toFixed(1)}" stroke="#e5e7eb" stroke-width="1"/>
<line x1="0" y1="${y(lo).toFixed(1)}" x2="${W}" y2="${y(lo).toFixed(1)}" stroke="#e5e7eb" stroke-width="1"/>
<path d="${d}" fill="none" stroke="${PURPLE}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
<circle cx="${x(pts.length - 1).toFixed(1)}" cy="${y(now).toFixed(1)}" r="5" fill="${PURPLE}"/>
</svg>
</div>
<div class="days" aria-hidden="true"><span>${esc(shortDate(first.day))}</span><span>${esc(shortDate(last.day))}</span></div>`;
}

/** "changed 4 times in the last 90 days" / "didn't change in the last 90 days". */
function changesSentence(name, n) {
  return n > 0
    ? `Rates at ${name} changed ${n} ${n === 1 ? 'time' : 'times'} in the last 90 days.`
    : `Rates at ${name} didn't change in the last 90 days.`;
}

const CSS = `
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:#3a3542;background:#fff;line-height:1.55}
a{color:${PURPLE}}
.wrap{max-width:760px;margin:0 auto;padding:0 16px}
header.top{border-bottom:1px solid #e5e7eb}
header.top .wrap{display:flex;align-items:center;justify-content:space-between;gap:12px;height:60px}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;font-size:18px;color:#1f1b24;text-decoration:none}
.brand img{width:32px;height:32px;border-radius:8px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:10px 18px;border-radius:10px;background:${PURPLE};color:#fff;font-weight:600;text-decoration:none;border:0}
.btn:hover{background:#6d28d9}
.btn.ghost{background:transparent;color:${PURPLE};border:1px solid ${PURPLE};min-height:40px;padding:8px 14px}
.crumbs{font-size:13px;color:#6b7280;margin:6px 0 0}
.crumbs a{display:inline-block;padding:10px 0;color:#6b7280;text-decoration:none}
.crumbs a:hover{text-decoration:underline}
.hero{display:flex;align-items:center;gap:14px;margin:8px 0 20px}
.logo{position:relative;width:56px;height:56px;flex:none;border-radius:12px;border:1px solid #e5e7eb;background:#f5f3ff;overflow:hidden;display:flex;align-items:center;justify-content:center}
.logo b{font-size:22px;color:${PURPLE}}
.logo img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:4px;background:#fff}
h1{font-size:26px;line-height:1.2;margin:0;color:#1f1b24}
.sub{margin:4px 0 0;color:#6b7280;font-size:14px}
h2{font-size:20px;margin:32px 0 12px;color:#1f1b24}
.card{border:1px solid #e5e7eb;border-radius:14px;padding:16px}
.locked{border-color:#c4b5fd;background:#faf7ff}
.locked ul{list-style:none;margin:0 0 14px;padding:0;display:grid;gap:8px}
.locked li{display:flex;align-items:center;justify-content:space-between;gap:12px;border:1px solid #e5e7eb;background:#fff;border-radius:10px;padding:12px}
.blur{display:flex;gap:10px;filter:blur(3px)}
.blur i{display:block;height:14px;width:120px;border-radius:4px;background:#d4d4d8}
.blur b{display:block;height:16px;width:52px;border-radius:4px;background:#ddd6fe}
.badge{display:inline-flex;align-items:center;gap:4px;border-radius:999px;background:${PURPLE};color:#fff;font-size:11px;font-weight:700;padding:3px 9px;white-space:nowrap}
.note{font-size:13px;color:#6b7280;margin:8px 0 0}
.route{margin-top:12px}
.rank{font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#6b7280;margin:0 0 6px}
.steps{list-style:none;margin:0 0 10px;padding:0;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.steps li{background:#f4f4f5;border-radius:8px;padding:4px 10px;font-weight:600;font-size:15px}
.steps li+li::before{content:"→";margin-right:6px;color:#9ca3af;font-weight:400}
.value{font-size:22px;font-weight:700;color:#1f1b24;margin:0}
.value small{font-size:14px;font-weight:500;color:#6b7280}
.row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
.chartbox{position:relative;margin:8px 0;padding-left:44px}
.chart{width:100%;height:auto;display:block}
.ax{position:absolute;left:0;width:38px;text-align:right;font-size:12px;color:#6b7280;transform:translateY(-50%)}
.days{display:flex;justify-content:space-between;font-size:12px;color:#6b7280;padding-left:44px}
.faq details{border-bottom:1px solid #e5e7eb;padding:12px 0}
.faq summary{cursor:pointer;font-weight:600;color:#1f1b24;min-height:24px}
.faq p{margin:8px 0 0}
.related{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.related a{display:flex;align-items:center;min-height:44px;min-width:0;overflow-wrap:anywhere;padding:10px 12px;border:1px solid #e5e7eb;border-radius:10px;text-decoration:none;color:#1f1b24;font-weight:600}
.related a:hover{border-color:${PURPLE}}
footer.site{margin-top:48px;border-top:1px solid #e5e7eb;background:#fafafa;padding:24px 0;font-size:14px;color:#6b7280}
footer.site nav{display:flex;flex-wrap:wrap;gap:0 16px;margin-bottom:8px}
footer.site a{display:inline-block;padding:10px 0;color:#6b7280;text-decoration:none}
.more a{display:inline-block;padding:10px 0}
footer.site a:hover{color:${PURPLE}}
@media (min-width:768px){h1{font-size:32px}.logo{width:64px;height:64px}}
`;

function head({ title, description, canonical, noindex = false, ld = null, gaId = '', slug = '' }) {
  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(canonical)}">`}
<meta property="og:type" content="website">
<meta property="og:site_name" content="SnapGain">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
${canonical ? `<meta property="og:url" content="${esc(canonical)}">` : ''}
<meta property="og:image" content="${SITE}/snapgain-bigger.png">
<meta property="og:locale" content="en_GB">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="${PURPLE}">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
${gaId ? `<meta name="sg-ga" content="${esc(gaId)}">` : ''}
${slug ? `<meta name="sg-store" content="${esc(slug)}">` : ''}
<style>${CSS}</style>
${ld ? ld.map((x) => `<script type="application/ld+json">${ldScript(x)}</script>`).join('\n') : ''}
<script src="/store-page.js" defer></script>
</head>`;
}

function topBar(slug) {
  return `<header class="top"><div class="wrap">
<a class="brand" href="/"><img src="/icons/icon-192.png" alt="" width="32" height="32">SnapGain</a>
<a class="btn ghost" href="${esc(signupHref(slug || 'page'))}" data-signup>Sign up free</a>
</div></header>`;
}

function footer() {
  const year = new Date().getUTCFullYear();
  return `<footer class="site"><div class="wrap">
<nav aria-label="Footer">
<a href="/">Home</a><a href="/features">Features</a><a href="/pricing">Pricing</a><a href="/about">About</a><a href="/faq">FAQ</a><a href="/contact">Contact</a>
<a href="/terms-of-service">Terms</a><a href="/privacy-policy">Privacy</a><a href="/cookie-policy">Cookies</a><a href="/refund-policy">Refunds</a>
</nav>
<p>© ${year} SnapGain. Rates are checked every day; always confirm the rate on the site before you buy.</p>
</div></footer>`;
}

function storeLogo(store) {
  // The initial sits under the logo: shown when there is no logo or it does
  // not load. alt="" because the H1 next to it names the store.
  const initial = esc(String(store.name || '?').trim().charAt(0).toUpperCase());
  const img =
    store.logo_url && /^https:\/\//i.test(store.logo_url)
      ? `<img src="${esc(store.logo_url)}" alt="" width="64" height="64" loading="eager" decoding="async">`
      : '';
  return `<span class="logo" aria-hidden="true"><b>${initial}</b>${img}</span>`;
}

function routeBlock(page) {
  const { store, route, locked, rank, amount = EXAMPLE_GBP } = page;
  const slug = store.slug;
  const n = Number(locked) || 0;
  const cards = Array.from({ length: n })
    .map(
      () =>
        `<li><span class="blur" aria-hidden="true"><i></i><b></b></span><span class="badge">${route ? 'Pays more' : 'Locked'}</span></li>`
    )
    .join('');
  const lockedHead = route
    ? `${n} better ${n === 1 ? 'route' : 'routes'} at ${store.name}`
    : `We found ${n} ${n === 1 ? 'route' : 'routes'} at ${store.name}`;
  const lockedHtml = n
    ? `<div class="card locked">
<p class="rank" style="color:${PURPLE}">${esc(lockedHead)}</p>
<ul aria-label="${n} locked ${n === 1 ? 'route' : 'routes'}">${cards}</ul>
<a class="btn" href="${esc(signupHref(slug))}" data-signup>Unlock the best routes, free</a>
<p class="note">Free account in 30 seconds · No card needed</p>
</div>`
    : '';
  if (!route) return lockedHtml;
  const checked = formatDate(page.updated_at);
  const open = route.link
    ? `<a class="btn ghost" href="${esc(route.link)}" rel="sponsored nofollow noopener" target="_blank">${esc(route.link_label || 'Open')}</a>`
    : '';
  return `${lockedHtml}
<div class="card route">
<p class="rank">${esc(ordinal(rank))} best route today</p>
<ol class="steps">${(route.steps || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
<div class="row">
<p class="value">${esc(route.display)} <small>on £${esc(amount)}${route.pct ? ` · ${esc(trim(route.pct))}%` : ''}</small></p>
${open}
</div>
${checked ? `<p class="note">Last checked ${esc(checked)}</p>` : ''}
</div>`;
}

function historyBlock(page) {
  const name = page.store.name;
  const n = Number(page.changes90) || 0;
  const svg = historySvg(page.history, { unit: page.history_unit, label: page.history_label, storeName: name });
  // We started taking a daily photo of the rates on 18/12/2026: a short
  // history says since when, not "90 days".
  const hist = page.history || [];
  const since = hist.length && hist.length < 85 ? `since ${shortDate(hist[0].day)}` : 'last 90 days';
  const intro = svg
    ? `<p class="note" style="margin:0">${esc(page.history_label)} at ${esc(name)}, ${esc(since)}</p>${svg}`
    : `<p>We are still building the history of this route: we take a photo of every rate once a day.</p>`;
  return `<h2>Rate history</h2>
<div class="card">
${intro}
<p style="margin:8px 0 0">${esc(changesSentence(name, n))} We check them every day.</p>
</div>`;
}

function faqBlock(faqs) {
  return `<h2>Questions</h2>
<div class="faq">${faqs.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div>`;
}

function relatedBlock(related) {
  if (!related?.length) return '';
  return `<h2>Similar stores</h2>
<ul class="related">${related.map((r) => `<li><a href="/cashback/${esc(r.slug)}">${esc(r.name)}</a></li>`).join('')}</ul>`;
}

/**
 * The whole page for one store. Throws when the data names NX: the page
 * then answers 500 rather than show it (the Edge Function never sends it).
 */
export function renderStorePage(page, { gaId = '' } = {}) {
  if (!page?.store?.slug || !page.store.name) throw new Error('store page: no store');
  const { store } = page;
  const faqs = faqItems(page);
  const ld = jsonLd(page, faqs);
  const forCheck = { route: page.route, faqs, history_label: page.history_label, related: page.related };
  if (NX_TEXT.test(JSON.stringify(forCheck))) throw new Error('store page: NX in the page data');

  const html = `${head({
    title: pageTitle(store.name),
    description: pageDescription(store.name),
    canonical: pageUrl(store.slug),
    ld,
    gaId,
    slug: store.slug,
  })}
<body>
${topBar(store.slug)}
<main class="wrap">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/#popular-stores">Cashback</a> › <span aria-current="page">${esc(store.name)}</span></nav>
<div class="hero">${storeLogo(store)}<div><h1>${esc(store.name)} cashback and discounts today</h1>
<p class="sub">Cashback sites, gift-card discounts and Avios at ${esc(store.name)}, compared every day for a £${esc(page.amount || EXAMPLE_GBP)} order.</p></div></div>
${routeBlock(page)}
${historyBlock(page)}
${faqBlock(faqs)}
${relatedBlock(page.related)}
<p class="more" style="margin-top:32px"><a href="/#popular-stores">More stores</a> · <a href="/pricing">Pricing</a></p>
</main>
${footer()}
</body>
</html>`;
  return html;
}

/**
 * The 404 for a store with no page: noindex, and a way to the search.
 * `temporary`: the page could not be built just now (503/500), so it says
 * to try again instead of "no page".
 */
export function renderNotFound({ slug = '', temporary = false } = {}) {
  const title = temporary ? 'Please try again in a moment' : 'We have no page for this store yet';
  const line = temporary
    ? "We couldn't load this store's routes just now. Please try again in a moment, or search the store on SnapGain."
    : 'Search any store on SnapGain to see the best way to buy there.';
  return `${head({
    title: temporary ? 'Try again in a moment | SnapGain' : 'Store not found | SnapGain',
    description: temporary ? line : 'We have no page for this store yet. Search any store on SnapGain to see how to save there.',
    canonical: '',
    noindex: true,
  })}
<body>
${topBar(slug)}
<main class="wrap">
<h1 style="margin-top:32px">${esc(title)}</h1>
<p>${esc(line)}</p>
<p><a class="btn" href="/#best-route">Search a store</a></p>
</main>
${footer()}
</body>
</html>`;
}
