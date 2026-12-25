/* eslint-env node */
// Calls the public-best-route Edge Function from a Vercel Function, with the
// same URL and publishable key the site's browser code uses (vercel.json
// "env"; the publishable key is public by design). No new variable.

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://ffowgyjdbgkphsflxybk.supabase.co';
const PUBLISHABLE_KEY = process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_fG0AhiV3dznAp7DcHm5jPA_jepTG5-W';

/**
 * POST `body` to public-best-route. -> { status, data } (data null when the
 * answer is not JSON). `fetchImpl` is for tests.
 */
export async function callPublicBestRoute(body, { fetchImpl = fetch, timeoutMs = 9000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${SUPABASE_URL}/functions/v1/public-best-route`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: PUBLISHABLE_KEY,
        Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}
