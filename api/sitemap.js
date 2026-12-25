/* eslint-env node */
// /sitemap.xml (vercel.json rewrite): the public pages plus every store
// page, from the public-best-route list (handover 25/12/2026). The old
// static public/sitemap.xml is gone: Vercel serves a file before a rewrite.

import { callPublicBestRoute } from './_lib/edge.js';
import { buildSitemap } from './_lib/sitemap.js';

export async function handleSitemap(req, res, { call = callPublicBestRoute } = {}) {
  let stores = [];
  let ok = false;
  try {
    const answer = await call({ list: true });
    if (answer.status === 200 && Array.isArray(answer.data?.stores)) {
      stores = answer.data.stores;
      ok = true;
    } else {
      console.error('[sitemap] edge function answered', answer.status);
    }
  } catch (err) {
    console.error('[sitemap]', err?.message || err);
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  // Without the store list, the public pages still go out, cached briefly.
  res.setHeader('Cache-Control', ok ? 'public, s-maxage=3600, stale-while-revalidate=86400' : 'public, s-maxage=300');
  res.end(buildSitemap(stores));
}

export default function handler(req, res) {
  return handleSitemap(req, res);
}
