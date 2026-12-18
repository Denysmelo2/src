// rate-alerts — the pure part: when an alert goes off, and the email.
// (handover docs/HANDOVER_CLAUDE_CODE_2026-12-18d-alerta-de-taxa.md; src 0068)
//
// One email per rise: an alert emails when today's rate reaches its level
// and it was not already above; it stays quiet while the rate stays there,
// and is armed again once the rate drops below. No rate today (no fresh
// offer) changes nothing, so a missed scrape never sends a repeat.
//
// One email a day per person with every alert of theirs that went off.
// Two versions:
//   * 'pro' (subscriber, trial or admin): store, today's rate, the level,
//     the platform and "See the best route" (the store page);
//   * 'free': store, today's rate and the level only (no platform, no
//     route, as the free daily email), and the free-trial button.
// Every account has up to 20 alerts and every active one is checked
// (owner, 18/12/2026; src 0069).
//
// Pure: tests/rateAlerts.test.js runs this file under plain Node.

import { esc, platformLabel } from '../daily-boost-digest/digest.ts';

export type AlertRow = {
  id: string;
  user_id: string;
  email: string;
  name: string | null;
  can_see_pro: boolean;
  emails_on: boolean;
  store_id: string;
  store_name: string;
  store_slug: string | null;
  kind: 'pct' | 'avios' | string;
  threshold: number | string;
  is_above: boolean;
  created_at: string;
};

export type RateRow = {
  store_id: string;
  best_pct: number | string | null;
  pct_platform: string | null;
  pct_offer_table: string | null;
  pct_up_to: boolean | null;
  best_avios: number | string | null;
};

export type Decision = 'fire' | 'still_above' | 'rearm' | 'below' | 'no_rate';

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};
const round2 = (x: number) => Math.round(x * 100) / 100;

/** The firing rule. */
export function decide(threshold: number, isAbove: boolean, rate: number | null): Decision {
  if (rate == null) return 'no_rate';
  if (rate >= threshold) return isAbove ? 'still_above' : 'fire';
  return isAbove ? 'rearm' : 'below';
}

export type Today = { rate: number; upTo: boolean; platform: string | null; offerTable: string | null };

/** Today's rate for an alert's kind, or null when the store has none. */
export function todayFor(kind: string, r: RateRow | undefined): Today | null {
  if (!r) return null;
  if (kind === 'avios') {
    const rate = num(r.best_avios);
    return rate != null && rate > 0 ? { rate, upTo: false, platform: 'Avios eStore', offerTable: 'points' } : null;
  }
  const rate = num(r.best_pct);
  return rate != null && rate > 0
    ? { rate, upTo: Boolean(r.pct_up_to), platform: r.pct_platform ? platformLabel(r.pct_platform) : null, offerTable: r.pct_offer_table }
    : null;
}

export type Fired = {
  alertId: string;
  storeId?: string;
  storeName: string;
  storeSlug: string | null;
  kind: string;
  threshold: number;
  today: Today;
};

export type UserPlan = {
  userId: string;
  email: string;
  name: string | null;
  version: 'pro' | 'free';
  fired: Fired[];
};

/** Every alert's decision, grouped: who gets an email, which alerts to
 *  mark as above (once the email is sent) and which to arm again. */
export function planAlerts(rows: AlertRow[], rates: RateRow[]) {
  const byStore = new Map((rates || []).map((r) => [r.store_id, r]));
  const byUser = new Map<string, AlertRow[]>();
  for (const a of rows || []) {
    if (!byUser.has(a.user_id)) byUser.set(a.user_id, []);
    byUser.get(a.user_id)!.push(a);
  }
  const emails: UserPlan[] = [];
  const rearm: string[] = [];
  let emailsOff = 0;
  for (const [userId, list] of byUser) {
    const first = list[0];
    if (!first.emails_on) {
      // "Turn off all emails": nothing is sent and nothing changes.
      emailsOff += list.length;
      continue;
    }
    const sorted = [...list].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || a.id.localeCompare(b.id));
    const fired: Fired[] = [];
    for (const a of sorted) {
      const threshold = num(a.threshold);
      if (threshold == null || threshold <= 0) continue;
      const today = todayFor(a.kind, byStore.get(a.store_id));
      const d = decide(threshold, Boolean(a.is_above), today?.rate ?? null);
      if (d === 'fire') fired.push({ alertId: a.id, storeId: a.store_id, storeName: a.store_name, storeSlug: a.store_slug, kind: a.kind, threshold, today: today! });
      else if (d === 'rearm') rearm.push(a.id);
    }
    if (fired.length) {
      emails.push({ userId, email: first.email, name: first.name, version: first.can_see_pro ? 'pro' : 'free', fired });
    }
  }
  return { emails, rearm, emailsOff };
}

/** "10%", "up to 10%", "8 Avios per £1". */
export function rateText(kind: string, rate: number, upTo = false): string {
  return kind === 'avios' ? `${round2(rate)} Avios per £1` : `${upTo ? 'up to ' : ''}${round2(rate)}%`;
}
/** The alert's level: "8%", "6 Avios per £1". */
export const levelText = (kind: string, threshold: number) => rateText(kind, threshold);

/** Where today's rate comes from, for subscribers: "cashback on Quidco",
 *  "off gift cards on JamDoughnut", "on the Avios eStore". */
export function sourceText(f: Fired): string {
  if (f.kind === 'avios') return 'on the Avios eStore';
  const where = f.today.platform ? ` on ${f.today.platform}` : '';
  return f.today.offerTable === 'gift_card' ? `off gift cards${where}` : `cashback${where}`;
}

export function subjectFor(fired: Fired[]): string {
  if (fired.length === 1) {
    const f = fired[0];
    return `${f.storeName} is paying ${rateText(f.kind, f.today.rate, f.today.upTo)} today (your alert: ${levelText(f.kind, f.threshold)})`;
  }
  return `${fired.length} of your rate alerts went off today`;
}

/** The push notice that goes with the email (src 0070): the email's
 *  subject as the title; subscribers also see where the rate comes from.
 *  The tap opens the store page (one alert) or /alerts (more). */
export function alertNotice(fired: Fired[], version: 'pro' | 'free'): { title: string; body: string; url: string; tag: string } | null {
  if (!fired.length) return null;
  const pro = version === 'pro';
  if (fired.length === 1) {
    const f = fired[0];
    return {
      title: subjectFor(fired),
      body: pro ? `${rateText(f.kind, f.today.rate, f.today.upTo)} ${sourceText(f)}. Tap to see the best route.` : 'Tap to see the store.',
      url: f.storeSlug || f.storeId ? `/store/${encodeURIComponent(f.storeSlug || f.storeId!)}?from=push_rate_alert` : '/alerts?from=push_rate_alert#rate-alerts',
      tag: 'rate-alert',
    };
  }
  const shown = fired.slice(0, 3).map((f) => `${f.storeName} ${rateText(f.kind, f.today.rate, f.today.upTo)}`);
  const more = fired.length - shown.length;
  return {
    title: subjectFor(fired),
    body: `${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`,
    url: '/alerts?from=push_rate_alert#rate-alerts',
    tag: 'rate-alert',
  };
}

const PURPLE = '#7c3aed';

export function renderAlertEmail(opts: {
  userName: string | null;
  version: 'pro' | 'free';
  fired: Fired[];
  appUrl: string;
  links: { manage: string; all: string; alertOff: Record<string, string> };
}) {
  const { userName, fired, appUrl, links } = opts;
  const free = opts.version === 'free';
  const subject = subjectFor(fired);
  const pricing = `${appUrl}/pricing?from=rate_alert`;
  const storeUrl = (f: Fired) =>
    `${appUrl}${f.storeSlug ? `/store/${encodeURIComponent(f.storeSlug)}` : `/search?q=${encodeURIComponent(f.storeName)}`}${f.storeSlug ? '?from=rate_alert' : '&from=rate_alert'}`;
  const hi = `Hi${userName ? ` ${esc(userName)}` : ''}`;
  const hiText = `Hi${userName ? ' ' + userName : ''}`;
  const intro =
    fired.length === 1
      ? `${hi}, the rate you were waiting for is here.`
      : `${hi}, ${fired.length} of the rates you were waiting for are here.`;
  const footLink = (href: string, text: string) => `<a href="${esc(href)}" style="color:#999;text-decoration:underline;">${text}</a>`;
  const button = (href: string, label: string) =>
    `<a href="${esc(href)}" style="display:inline-block;background-color:#7D4DFB;background-image:linear-gradient(90deg,#7D4DFB,#FF3FCE);color:#ffffff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:600;font-size:14px;">${label}</a>`;

  const rows = fired
    .map(
      (f) => `<tr><td style="padding:14px 24px;border-bottom:1px solid #eee;">
        <div style="font-weight:600;font-size:16px;color:#1a1a1a;">${esc(f.storeName)}</div>
        <div style="font-size:15px;color:#0f7a3a;line-height:22px;">Today: <strong>${esc(rateText(f.kind, f.today.rate, f.today.upTo))}</strong>${free ? '' : ` ${esc(sourceText(f))}`}</div>
        <div style="font-size:13px;color:#666;line-height:20px;">Your alert: ${esc(levelText(f.kind, f.threshold))} or more</div>
        <div style="margin-top:10px;">${free ? button(pricing, 'Start your free trial to see the best route') : button(storeUrl(f), 'See the best route')}</div>
        ${links.alertOff[f.alertId] ? `<div style="margin-top:8px;"><a href="${esc(links.alertOff[f.alertId])}" style="font-size:12px;color:#999;text-decoration:underline;">Turn off this alert</a></div>` : ''}
      </td></tr>`
    )
    .join('');

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f7f7f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f7f7f8;padding:24px 0;">
<tr><td align="center">
  <table role="presentation" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;">
    <tr><td align="center" style="padding:24px 24px 4px;">
      <a href="${appUrl}" style="text-decoration:none;"><img src="https://snapgain.uk/email/snapgain-logo-email.png" width="150" alt="SnapGain" style="display:block;width:150px;max-width:55%;height:auto;border:0;"></a>
    </td></tr>
    <tr><td style="padding:16px 24px 8px;">
      <h1 style="margin:0 0 8px;font-size:22px;color:#1a1a1a;">${esc(subject)}</h1>
      <p style="margin:0;color:#555;font-size:14px;line-height:20px;">${intro} Rates change every day: ${free ? 'start your free trial to see the platform and the best route before you buy.' : 'open the store page for the best route before you buy.'}</p>
    </td></tr>
    <tr><td><table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rows}</table></td></tr>
    <tr><td style="padding:20px 24px 24px;">
      <p style="margin:0;color:#999;font-size:12px;line-height:18px;text-align:center;">
        You’re getting this because you set a rate alert on SnapGain. You’ll hear again only after the rate drops below your level and comes back.
        ${footLink(links.manage, 'Manage your alerts')} · ${footLink(links.all, 'Turn off all emails')}. No sign-in needed to turn them off. Or email support@snapgain.uk.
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
    `${hiText},`,
    '',
    fired.length === 1 ? 'The rate you were waiting for is here.' : `${fired.length} of the rates you were waiting for are here.`,
    '',
    ...fired.flatMap((f) => [
      `- ${f.storeName}: today ${rateText(f.kind, f.today.rate, f.today.upTo)}${free ? '' : ` ${sourceText(f)}`} (your alert: ${levelText(f.kind, f.threshold)} or more)`,
      free ? `    Start your free trial to see the best route: ${pricing}` : `    See the best route: ${storeUrl(f)}`,
      ...(links.alertOff[f.alertId] ? [`    Turn off this alert: ${links.alertOff[f.alertId]}`] : []),
    ]),
    '',
    `Manage your alerts: ${links.manage}`,
    `Turn off all emails: ${links.all} (no sign-in needed), or email support@snapgain.uk.`,
    '',
    'SnapGain is a trading name of Denys Ferreira Goncalves de Melo, 3 Union Way, Ambrose House, London NW10 6FH, United Kingdom.',
  ].join('\n');

  return { subject, html, text };
}
