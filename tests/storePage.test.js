// The public store pages, /cashback/:slug (handover 25/12/2026): the data
// (lib/publicStorePage.js, run in the public-best-route Edge Function) and
// the HTML, sitemap and handlers the Vercel Functions serve (api/).
// The owner's rules: the page shows what the search with no login shows
// (the 3rd best route, the 2 best only counted), never NX, and no number
// of a locked route anywhere; only stores with 3+ platforms get a page.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/aliasLoader.mjs', import.meta.url);
const sp = await import('../src/lib/publicStorePage.js');
const { pickPublicRoute, loadPublicBestRoute } = await import('../src/lib/publicBestRoute.js');
const html = await import('../api/_lib/storePage.js');
const { buildSitemap, STATIC_PAGES } = await import('../api/_lib/sitemap.js');
const { handleCashback } = await import('../api/cashback.js');
const { handleSitemap } = await import('../api/sitemap.js');
const { pickPopular, POPULAR_SLUGS } = await import('../src/lib/popularStores.js');
const { readPublicAnswer } = await import('../src/lib/publicRoute.js');

const NX = /\bnx\b|nx[\s_-]*rewards|nxrewards/i;
const NOW = new Date().toISOString();
const BOOTS = '11111111-0000-4000-8000-000000000001';
const SUPERDRUG = '11111111-0000-4000-8000-000000000002';
const TINY = '11111111-0000-4000-8000-000000000003';
const LUSH = '11111111-0000-4000-8000-000000000004';

// supabase-js stand-in: from(table) chains, awaited as { data, error };
// eq/in filters and range() applied; rpc('store_rate_history').
function fakeClient(tables, history = []) {
  const reads = [];
  return {
    reads,
    rpc(name, args) {
      reads.push(`rpc:${name}`);
      return Promise.resolve({ data: history.filter((r) => !r.store || r.store === args.p_store_id), error: null });
    },
    from(table) {
      const filters = [];
      let single = false;
      let range = null;
      const q = {
        select: () => q, order: () => q, gte: () => q, not: () => q, or: () => q, limit: () => q,
        eq: (k, v) => (filters.push((r) => r[k] === v), q),
        in: (k, vs) => (filters.push((r) => vs.includes(r[k])), q),
        range: (a, b) => ((range = [a, b]), q),
        maybeSingle: () => ((single = true), q),
        then(ok, bad) {
          reads.push(table);
          let rows = (tables[table] || []).filter((r) => filters.every((f) => f(r)));
          if (range) rows = rows.slice(range[0], range[1] + 1);
          return Promise.resolve({ data: single ? rows[0] || null : rows, error: null }).then(ok, bad);
        },
      };
      return q;
    },
  };
}

const offer = (store_id, o) => ({ store_id, is_active: true, last_verified_at: NOW, ...o });
const TABLES = {
  stores: [
    { id: BOOTS, slug: 'boots', name: 'Boots', category: ['gift-card', 'beauty', 'health'], logo_url: 'https://cdn.example/boots.png', domain: 'boots.com', is_active: true, in_nx_network: true },
    { id: SUPERDRUG, slug: 'superdrug', name: 'Superdrug', category: ['beauty', 'health'], is_active: true },
    { id: LUSH, slug: 'lush', name: 'Lush', category: ['beauty'], is_active: true },
    { id: TINY, slug: 'tiny-shop', name: 'Tiny Shop', category: ['beauty'], is_active: true },
  ],
  cashback_offers: [
    // Boots: NX pays most, then Quidco, then Rakuten (the 3rd: shown).
    offer(BOOTS, { id: 'b1', platform: 'NX Rewards', rate: 10, affiliate_link: 'https://www.nxrewards.com/boots' }),
    offer(BOOTS, { id: 'b2', platform: 'Quidco', rate: 7.7 }),
    offer(BOOTS, { id: 'b3', platform: 'Rakuten', rate: 6.6 }),
    offer(BOOTS, { id: 'b4', platform: 'TopCashback', rate: 9, is_active: false }), // retired, inactive
    offer(SUPERDRUG, { id: 's1', platform: 'Quidco', rate: 3 }),
    offer(SUPERDRUG, { id: 's2', platform: 'Rakuten', rate: 2 }),
    offer(LUSH, { id: 'l1', platform: 'Quidco', rate: 3 }),
    offer(LUSH, { id: 'l2', platform: 'Rakuten', rate: 2 }),
    offer(LUSH, { id: 'l3', platform: 'EverUp', rate: 1 }),
    // Tiny Shop: 2 platforms only (NX does not count): no page.
    offer(TINY, { id: 't1', platform: 'Quidco', rate: 4 }),
    offer(TINY, { id: 't2', platform: 'NX Rewards', rate: 10 }),
    offer(TINY, { id: 't3', platform: 'Rakuten', rate: 3 }),
  ],
  gift_card_offers: [offer(SUPERDRUG, { id: 'g1', platform: 'JamDoughnut', discount_pct: 1 })],
  point_offers: [offer(BOOTS, { id: 'p1', airline: 'british airways avios', earn_rate: 1 })],
  point_bonus_offers: [],
  student_offers: [offer(BOOTS, { id: 'st1', platform: 'unidays', discount_pct: 10, title: '10% off' })],
  curated_strategies: [],
  miles_programs: [],
  platform: [],
};
const HISTORY = [
  { store: BOOTS, day: '2026-12-20', offer_table: 'cashback', platform: 'rakuten', unit: 'pct', rate: 5 },
  { store: BOOTS, day: '2026-12-21', offer_table: 'cashback', platform: 'rakuten', unit: 'pct', rate: 5 },
  { store: BOOTS, day: '2026-12-22', offer_table: 'cashback', platform: 'rakuten', unit: 'pct', rate: 6.6 },
  { store: BOOTS, day: '2026-12-20', offer_table: 'cashback', platform: 'quidco', unit: 'pct', rate: 7.7 },
  { store: BOOTS, day: '2026-12-21', offer_table: 'cashback', platform: 'quidco', unit: 'pct', rate: 4 },
  { store: BOOTS, day: '2026-12-22', offer_table: 'cashback', platform: 'quidco', unit: 'pct', rate: 7.7 },
  { store: BOOTS, day: '2026-12-21', offer_table: 'cashback', platform: 'NX Rewards', unit: 'pct', rate: 10 },
  { store: BOOTS, day: '2026-12-22', offer_table: 'cashback', platform: 'NX Rewards', unit: 'pct', rate: 12 },
];

// Locked routes at Boots for £50: NX 10% = £5.00, Quidco 7.7% = £3.85.
const LOCKED_NUMBERS = ['£5.00', '£3.85', '7.7', '3.85', '10%', '"pct":10', '"pct":7.7', '"rate":12'];

async function bootsPage() {
  return sp.loadPublicStorePage(fakeClient(TABLES, HISTORY), 'boots');
}

// ── data ───────────────────────────────────────────────────────────────

test('platforms that count: NX and retired ones never do; 3 makes a page', () => {
  const offers = {
    cashbackOffers: [{ platform: 'Quidco' }, { platform: 'NX Rewards' }, { platform: 'nxrewards' }, { platform: 'TopCashback' }],
    giftCardOffers: [{ platform: 'JamDoughnut' }, { platform: 'quidco-giftcards' }],
    pointOffers: [{ airline: 'british airways avios' }],
  };
  assert.deepEqual([...sp.pagePlatforms(offers)].sort(), ['british airways avios', 'jamdoughnut', 'quidco', 'quidco-giftcards']);
  assert.equal(sp.hasStorePage(offers), true);
  assert.equal(sp.hasStorePage({ cashbackOffers: [{ platform: 'Quidco' }, { platform: 'NX Rewards' }, { platform: 'Rakuten' }] }), false);
});

test('the Boots page: the 3rd route, 2 locked, no NX and no locked number anywhere', async () => {
  const page = await bootsPage();
  assert.equal(page.rank, 3);
  assert.equal(page.locked, 2);
  assert.deepEqual(page.route.steps, ['Rakuten']);
  assert.equal(page.route.display, '£3.30');
  const sent = JSON.stringify(page);
  assert.equal(NX.test(sent), false, sent);
  for (const n of LOCKED_NUMBERS) assert.equal(sent.includes(n), false, `${n} in ${sent}`);
  assert.deepEqual(page.store, { id: BOOTS, slug: 'boots', name: 'Boots', category: 'beauty', logo_url: 'https://cdn.example/boots.png', domain: 'boots.com' });
  assert.equal(page.amount, 50);
});

test('history is only the shown platform; changes count every platform, as a number', async () => {
  const page = await bootsPage();
  assert.deepEqual(page.history, [
    { day: '2026-12-20', rate: 5 },
    { day: '2026-12-21', rate: 5 },
    { day: '2026-12-22', rate: 6.6 },
  ]);
  assert.equal(page.history_label, 'Rakuten');
  assert.equal(page.history_unit, 'pct');
  // Rakuten 1 change, Quidco 2, NX 1.
  assert.equal(page.changes90, 4);
});

test('student yes/no only, similar stores with a page only, and when the route was read', async () => {
  const page = await bootsPage();
  assert.equal(page.student, true);
  assert.equal(/unidays|10% off/i.test(JSON.stringify(page)), false);
  assert.deepEqual(page.related, [
    { slug: 'superdrug', name: 'Superdrug' },
    { slug: 'lush', name: 'Lush' },
  ]);
  assert.equal(page.updated_at, NOW);
});

test('a store with 2 platforms (NX not counted) has no page and is not in the list', async () => {
  assert.equal(await sp.loadPublicStorePage(fakeClient(TABLES), 'tiny-shop'), null);
  assert.equal(await sp.loadPublicStorePage(fakeClient(TABLES), 'no-such-store'), null);
  assert.equal(await sp.loadPublicStorePage(fakeClient(TABLES), "x' or 1=1"), null);
  const list = await sp.loadPageList(fakeClient(TABLES), { fresh: true });
  assert.deepEqual(list.map((s) => s.slug), ['boots', 'lush', 'superdrug']);
  assert.deepEqual(Object.keys(list[0]).sort(), ['name', 'slug', 'updated_at']);
});

test('the list reads every page of offers (more than 1000 rows)', async () => {
  const many = { ...TABLES, cashback_offers: [...TABLES.cashback_offers] };
  for (let i = 0; i < 2500; i += 1) many.cashback_offers.push(offer('ffffffff-0000-4000-8000-000000000000', { id: `x${i}`, platform: 'Quidco', rate: 1 }));
  // The 3rd platform of Lush is past row 1000.
  many.cashback_offers = many.cashback_offers.filter((o) => o.id !== 'l3');
  many.cashback_offers.push(offer(LUSH, { id: 'l3', platform: 'EverUp', rate: 1 }));
  const list = await sp.loadPageList(fakeClient(many), { fresh: true });
  assert.ok(list.some((s) => s.slug === 'lush'));
});

test('the search answer says whether the store has a page', async () => {
  const yes = await loadPublicBestRoute(fakeClient(TABLES), BOOTS, 50, sp.hasStorePage);
  const no = await loadPublicBestRoute(fakeClient(TABLES), TINY, 50, sp.hasStorePage);
  assert.equal(yes.has_page, true);
  assert.equal(no.has_page, false);
  assert.equal(readPublicAnswer(yes).hasPage, true);
  assert.equal(readPublicAnswer({ route: null, rank: null, locked: 1 }).hasPage, false);
});

test('related: shared categories first, never itself, never "gift-card" alone', () => {
  const store = { id: 'a', slug: 'a', category: ['gift-card', 'fashion', 'sports'] };
  const stores = [
    { id: 'a', slug: 'a', name: 'A', category: ['fashion'] },
    { id: 'b', slug: 'b', name: 'B', category: ['gift-card'] },
    { id: 'c', slug: 'c', name: 'C', category: ['fashion'], platforms: 5 },
    { id: 'd', slug: 'd', name: 'D', category: ['fashion', 'sports'], platforms: 3 },
  ];
  assert.deepEqual(sp.pickRelated(store, stores).map((s) => s.slug), ['d', 'c']);
  assert.deepEqual(sp.pickRelated({ id: 'z', category: ['gift-card'] }, stores), []);
});

test('no history for a curated route or a fixed Avios bonus', () => {
  assert.equal(sp.routeSource({ source: 'curated', title: 'x' }), null);
  assert.equal(sp.routeSource({ source: 'auto', strategy: { layers: [{ kind: 'points', platform: 'avios', fixedBonus: true }] } }), null);
  assert.deepEqual(sp.routeSource({ source: 'auto', strategy: { layers: [{ kind: 'gift_card', platform: 'JamDoughnut', lastVerifiedAt: NOW }] } }), {
    offer_table: 'gift_card',
    platform: 'JamDoughnut',
    verified_at: NOW,
  });
});

// ── HTML ───────────────────────────────────────────────────────────────

test('the page: title, description, canonical, H1 and no rate in title or description', async () => {
  const page = await bootsPage();
  const out = html.renderStorePage(page, { gaId: 'G-TEST123' });
  assert.match(out, /<title>Boots cashback today: best way to save \| SnapGain<\/title>/);
  assert.match(out, /<meta name="description" content="Compare cashback, gift-card discounts and Avios at Boots\. See today&#39;s routes and unlock the best ones free\.">/);
  assert.match(out, /<link rel="canonical" href="https:\/\/snapgain\.uk\/cashback\/boots">/);
  assert.match(out, /<h1>Boots cashback and discounts today<\/h1>/);
  assert.equal(/\d/.test(html.pageTitle('Boots') + html.pageDescription('Boots')), false);
  assert.match(out, /3rd best route today/);
  assert.match(out, /£3\.30/);
  assert.match(out, /Last checked /);
  assert.match(out, /href="\/auth\/signup\?from=cashback_boots" data-signup>Unlock the best routes, free/);
  assert.match(out, /Free account in 30 seconds · No card needed/);
  assert.equal((out.match(/Pays more/g) || []).length, 2);
  assert.match(out, /Rates at Boots changed 4 times in the last 90 days\. We check them every day\./);
  assert.match(out, /Rakuten at Boots, since 20 Dec/);
  assert.match(out, /<svg class="chart"/);
  assert.match(out, /href="\/cashback\/superdrug"/);
  assert.match(out, /<meta name="sg-ga" content="G-TEST123">/);
  assert.equal(/<script>(?!<)/.test(out), false, 'no inline script (CSP)');
});

test('the page never names NX nor shows a locked number', async () => {
  const out = html.renderStorePage(await bootsPage());
  assert.equal(NX.test(out), false);
  for (const n of ['£5.00', '£3.85', '7.7%', '3.85', '10%', '12%']) assert.equal(out.includes(n), false, n);
});

test('JSON-LD: valid BreadcrumbList and FAQPage with the page questions; no Offer, Product or rating', async () => {
  const out = html.renderStorePage(await bootsPage());
  const blocks = [...out.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.deepEqual(blocks.map((b) => b['@type']), ['BreadcrumbList', 'FAQPage']);
  assert.deepEqual(blocks[0].itemListElement.map((i) => i.name), ['Home', 'Cashback', 'Boots']);
  assert.equal(blocks[0].itemListElement[2].item, 'https://snapgain.uk/cashback/boots');
  const qs = blocks[1].mainEntity.map((q) => q.name);
  assert.ok(qs.includes('How do I get cashback at Boots?'));
  assert.ok(qs.includes('Can I combine a gift card with cashback at Boots?'));
  assert.ok(qs.includes('Is there a student discount at Boots?'));
  assert.ok(qs.includes('How often do Boots cashback rates change?'));
  for (const q of blocks[1].mainEntity) {
    assert.equal(q.acceptedAnswer['@type'], 'Answer');
    assert.ok(out.includes(html.esc(q.name)), 'every FAQ is on the page too');
  }
  assert.equal(/"@type":"(Offer|Product|AggregateRating)"/.test(JSON.stringify(blocks)), false);
});

test('the gift-card answer follows the engine: Rakuten never stacks with a gift card', () => {
  const faq = html.faqItems({ store: { name: 'Boots', slug: 'boots' }, route: null, locked: 2, changes90: 0, student: false });
  const gc = faq.find((f) => /gift card/.test(f.q));
  assert.match(gc.a, /Rakuten/);
  assert.equal(NX.test(JSON.stringify(faq)), false);
  assert.match(faq.find((f) => /student/.test(f.q)).a, /haven't found a student discount/);
});

test('a short history: no chart, a sentence instead', () => {
  const page = { store: { id: 'x', slug: 'tiny', name: 'Tiny' }, amount: 50, route: { title: 'Quidco', steps: ['Quidco'], display: '£1.00', pct: 2 }, rank: 3, locked: 2, history: [{ day: '2026-12-25', rate: 2 }], history_label: 'Quidco', history_unit: 'pct', changes90: 1, student: false, related: [], updated_at: NOW };
  const out = html.renderStorePage(page);
  assert.equal(out.includes('<svg class="chart"'), false);
  assert.match(out, /still building the history/);
  assert.match(out, /changed 1 time in/);
  const none = html.renderStorePage({ ...page, changes90: 0 });
  assert.match(none, /Rates at Tiny didn&#39;t change in the last 90 days\. We check them every day\./);
});

test('store names are escaped everywhere', () => {
  const page = { store: { id: 'x', slug: 'm-and-s', name: 'M&S <b>' }, amount: 50, route: null, rank: null, locked: 2, history: [], changes90: 0, student: false, related: [] };
  const out = html.renderStorePage(page);
  assert.equal(out.includes('M&S <b>'), false);
  assert.match(out, /M&amp;S &lt;b&gt; cashback today/);
});

test('a page whose data names NX is refused', () => {
  const page = { store: { id: 'x', slug: 'x', name: 'X' }, route: { title: 'NX Rewards', steps: ['NX Rewards'], display: '£5.00', pct: 10 }, rank: 3, locked: 2, history: [] };
  assert.throws(() => html.renderStorePage(page), /NX/);
});

test('the 404: noindex, no canonical, a link to the search', () => {
  const out = html.renderNotFound({ slug: 'tiny-shop' });
  assert.match(out, /<meta name="robots" content="noindex">/);
  assert.equal(out.includes('rel="canonical"'), false);
  assert.match(out, /href="\/#best-route"/);
});

// ── sitemap ────────────────────────────────────────────────────────────

test('sitemap: the 10 public pages plus every store page = 462 URLs for 452 stores', () => {
  const stores = Array.from({ length: 452 }, (_, i) => ({ slug: `store-${i}`, updated_at: '2026-12-24T05:00:00Z' }));
  const xml = buildSitemap([...stores, { slug: 'store-1' }, { slug: '../etc' }]);
  assert.equal(STATIC_PAGES.length, 10);
  assert.equal((xml.match(/<url>/g) || []).length, 462);
  assert.match(xml, /<loc>https:\/\/snapgain\.uk\/cashback\/store-0<\/loc>\n    <lastmod>2026-12-24<\/lastmod>/);
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.equal(xml.includes('etc'), false);
});

// ── handlers ───────────────────────────────────────────────────────────

function fakeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    end(b) {
      this.body = b;
    },
  };
}

test('/cashback/boots: 200, cached an hour at the edge, full HTML', async () => {
  const page = await bootsPage();
  const res = fakeRes();
  let asked = null;
  await handleCashback({ query: { slug: 'boots' } }, res, { call: async (b) => ((asked = b), { status: 200, data: page }), gaId: '' });
  assert.deepEqual(asked, { slug: 'boots' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'public, s-maxage=3600, stale-while-revalidate=86400');
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.body, /<h1>Boots cashback and discounts today<\/h1>/);
});

test('/cashback/<no page>: 404 noindex; a bad slug never reaches the function; errors are 503', async () => {
  const res = fakeRes();
  await handleCashback({ query: { slug: 'tiny-shop' } }, res, { call: async () => ({ status: 404, data: { error: 'no page' } }) });
  assert.equal(res.statusCode, 404);
  assert.equal(res.headers['x-robots-tag'], 'noindex');
  assert.match(res.body, /noindex/);

  const bad = fakeRes();
  let called = false;
  await handleCashback({ query: { slug: '<script>' } }, bad, { call: async () => ((called = true), { status: 200 }) });
  assert.equal(bad.statusCode, 404);
  assert.equal(called, false);

  const down = fakeRes();
  await handleCashback({ query: { slug: 'boots' } }, down, { call: async () => ({ status: 500, data: null }) });
  assert.equal(down.statusCode, 503);
  assert.equal(down.headers['cache-control'], 'no-store');

  // The function before 25/12 answers a { slug } request with 400.
  const old = fakeRes();
  await handleCashback({ query: { slug: 'boots' } }, old, { call: async () => ({ status: 400, data: { error: 'store_id must be a UUID' } }) });
  assert.equal(old.statusCode, 503);
  assert.equal(old.headers['cache-control'], 'no-store');
  assert.match(old.body, /try again in a moment/i);
  assert.doesNotMatch(old.body, /no page for this store/);
  assert.match(old.body, /noindex/);
});

test('/sitemap.xml: XML from the list; without it, the public pages still go out', async () => {
  const res = fakeRes();
  await handleSitemap({}, res, { call: async () => ({ status: 200, data: { stores: [{ slug: 'boots', updated_at: NOW }] } }) });
  assert.match(res.headers['content-type'], /application\/xml/);
  assert.equal((res.body.match(/<url>/g) || []).length, 11);
  const down = fakeRes();
  await handleSitemap({}, down, { call: async () => { throw new Error('down'); } });
  assert.equal((down.body.match(/<url>/g) || []).length, 10);
  assert.equal(down.headers['cache-control'], 'public, s-maxage=300');
});

// ── landing ────────────────────────────────────────────────────────────

test('Popular stores: the fixed order, only stores with a page, at most 24', () => {
  const list = POPULAR_SLUGS.map((slug) => ({ slug, name: slug.toUpperCase() }));
  const picked = pickPopular(list.filter((s) => s.slug !== 'argos'));
  assert.equal(picked.length, 24);
  assert.equal(picked[0].slug, 'boots');
  assert.equal(picked[1].slug, 'currys');
  assert.equal(picked.some((s) => s.slug === 'argos'), false);
  assert.deepEqual(pickPopular([]), []);
});

test('pickPublicRoute keeps the item on the server side only', () => {
  const r = pickPublicRoute([]);
  assert.deepEqual(r, { item: null, view: null, rank: null, better: 0 });
});
