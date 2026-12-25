// /sitemap.xml (handover 25/12/2026): the site's public pages plus one
// /cashback/:slug per store with a page, with lastmod. Built by
// api/sitemap.js from the public-best-route list.

import { SITE, esc } from './storePage.js';

/** The pages the old static public/sitemap.xml listed. */
export const STATIC_PAGES = [
  { path: '/', changefreq: 'weekly', priority: '1.0' },
  { path: '/features', changefreq: 'monthly', priority: '0.8' },
  { path: '/pricing', changefreq: 'monthly', priority: '0.9' },
  { path: '/about', changefreq: 'monthly', priority: '0.5' },
  { path: '/faq', changefreq: 'monthly', priority: '0.6' },
  { path: '/contact', changefreq: 'monthly', priority: '0.6' },
  { path: '/privacy-policy', changefreq: 'yearly', priority: '0.2' },
  { path: '/terms-of-service', changefreq: 'yearly', priority: '0.2' },
  { path: '/cookie-policy', changefreq: 'yearly', priority: '0.2' },
  { path: '/refund-policy', changefreq: 'yearly', priority: '0.2' },
];

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
const day = (iso) => {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
};

/** stores: [{ slug, updated_at }] -> the sitemap XML. */
export function buildSitemap(stores = []) {
  const urls = STATIC_PAGES.map(
    (p) => `  <url>\n    <loc>${SITE}${p.path}</loc>\n    <changefreq>${p.changefreq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>`
  );
  const seen = new Set();
  for (const s of stores || []) {
    if (!s || !SLUG.test(String(s.slug)) || seen.has(s.slug)) continue;
    seen.add(s.slug);
    const lastmod = day(s.updated_at);
    urls.push(
      `  <url>\n    <loc>${SITE}/cashback/${esc(s.slug)}</loc>\n${lastmod ? `    <lastmod>${lastmod}</lastmod>\n` : ''}    <changefreq>daily</changefreq>\n    <priority>0.7</priority>\n  </url>`
    );
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
