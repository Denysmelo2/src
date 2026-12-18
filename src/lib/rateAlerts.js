// Rate alerts on the site (handover 18/12/2026 (d); src 0068): the
// suggested level, how an alert reads, and what to say when the limit is
// reached. Pure: tests/rateAlertsUi.test.js.

import { bestSeen, daysBefore, sliceFrom } from '@/lib/rateHistory';

export const FREE_LIMIT = 1;
export const PRO_LIMIT = 20;

const round2 = (x) => Math.round(x * 100) / 100;

/** "8%", "6 Avios per £1". */
export function levelText(kind, value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return '';
  return kind === 'avios' ? `${round2(v)} Avios per £1` : `${round2(v)}%`;
}

/** Today's rate as /alerts shows it: "10%", "up to 10%", "6 Avios per £1", or "No rate today". */
export function todayText(alert) {
  if (alert?.today_rate == null) return 'No rate today';
  return `${alert.kind === 'pct' && alert.today_up_to ? 'up to ' : ''}${levelText(alert.kind, alert.today_rate)}`;
}

/**
 * The levels the form starts with: the best seen in the last 90 days
 * (store_rate_history, 0064), % and Avios per £1. null when there is none.
 * `sources`: lib/rateHistory.js groupSeries; `today`: 'YYYY-MM-DD'.
 */
export function suggestedLevels(sources, today) {
  const last90 = sliceFrom(sources || [], daysBefore(today, 89));
  const pct = bestSeen(last90, 'pct');
  const avios = bestSeen(
    last90.filter((s) => /avios/i.test(String(s.platform || ''))),
    'points'
  );
  return { pct: pct ? round2(pct.rate) : null, avios: avios ? round2(avios.rate) : null };
}

/**
 * A level typed in the form -> a number, or an error to show.
 * % between 0 and 100; Avios per £1 up to 1,000.
 */
export function parseLevel(kind, raw) {
  const s = String(raw ?? '').trim().replace(',', '.').replace(/%$/, '');
  if (!s) return { error: 'Enter a number.' };
  const v = Number(s);
  if (!Number.isFinite(v) || v <= 0) return { error: 'Enter a number above 0.' };
  if (kind === 'pct' && v > 100) return { error: 'A rate can’t be above 100%.' };
  if (kind === 'avios' && v > 1000) return { error: 'Enter up to 1,000 Avios per £1.' };
  return { value: round2(v) };
}

/**
 * The database's answer when the limit is reached (0068's trigger) ->
 * { text, trial } (trial: offer the free trial), or null for other errors.
 * Also used before trying, with the count the page already has.
 */
export function limitInfo({ error, count, isPro } = {}) {
  const hint = error?.hint || '';
  if (hint === 'rate_alert_limit_free' || (!error && !isPro && count >= FREE_LIMIT)) {
    return { text: `Free accounts have ${FREE_LIMIT} rate alert. Start your free trial for up to ${PRO_LIMIT}.`, trial: true };
  }
  if (hint === 'rate_alert_limit_pro' || (!error && isPro && count >= PRO_LIMIT)) {
    return { text: `You have ${PRO_LIMIT} rate alerts, the most an account can have. Remove one to add another.`, trial: false };
  }
  return null;
}

/** "Last alert: 18 Dec", or null when it never went off. */
export function lastAlertText(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `Last alert: ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/London' })}`;
}
