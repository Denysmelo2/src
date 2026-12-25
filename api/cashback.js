/* eslint-env node */
// /cashback/:slug (vercel.json rewrite to /api/cashback?slug=:slug): the
// public store page for Google, as complete HTML (handover 25/12/2026).
// Data from the public-best-route Edge Function; HTML from
// api/_lib/storePage.js.

import { callPublicBestRoute } from './_lib/edge.js';
import { renderNotFound, renderStorePage } from './_lib/storePage.js';

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
const CACHE_OK = 'public, s-maxage=3600, stale-while-revalidate=86400';

function send(res, status, html, cache) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  if (status !== 200) res.setHeader('X-Robots-Tag', 'noindex');
  res.end(html);
}

/** The handler, with its Edge Function call injectable for tests. */
export async function handleCashback(req, res, { call = callPublicBestRoute, gaId = process.env.VITE_GA4_MEASUREMENT_ID || '' } = {}) {
  const raw = Array.isArray(req.query?.slug) ? req.query.slug[0] : req.query?.slug;
  const slug = String(raw || '').toLowerCase();
  if (!SLUG.test(slug)) return send(res, 404, renderNotFound({}), 'public, s-maxage=3600');
  let answer;
  try {
    answer = await call({ slug });
  } catch (err) {
    console.error('[cashback page]', slug, err?.message || err);
    return send(res, 503, renderNotFound({ slug, temporary: true }), 'no-store');
  }
  // Only the function's own 404 means "no page": the slug rule is the same
  // on both sides, so a 400 means a function that doesn't know { slug } (an
  // older deploy) and must not be cached as a missing page.
  if (answer.status === 404) {
    return send(res, 404, renderNotFound({ slug }), 'public, s-maxage=3600');
  }
  if (answer.status !== 200 || !answer.data?.store) {
    console.error('[cashback page]', slug, 'edge function answered', answer.status);
    return send(res, 503, renderNotFound({ slug, temporary: true }), 'no-store');
  }
  try {
    return send(res, 200, renderStorePage(answer.data, { gaId }), CACHE_OK);
  } catch (err) {
    console.error('[cashback page]', slug, err?.message || err);
    return send(res, 500, renderNotFound({ slug, temporary: true }), 'no-store');
  }
}

export default function handler(req, res) {
  return handleCashback(req, res);
}
