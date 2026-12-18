// Web Push with VAPID (RFC 8291 / 8292) for push-notify and rate-alerts
// (src 0070). npm:web-push, checked under Deno 2.1 against a local push
// service: the payload decrypts (aes128gcm) and the VAPID JWT verifies;
// a 410 comes back as WebPushError with statusCode.
//
// The VAPID keys come from the Vault (rpc get_vapid_keys, service role
// only). The private key is never logged or returned.

import webpush from 'npm:web-push@3.6.7';
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { afterSend, type Notice } from './pushRules.ts';

export type Device = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string; fail_count: number };
export type Vapid = { publicKey: string; privateKey: string };

const CONTACT = 'mailto:support@snapgain.uk';

/** The VAPID keys, or null when they are not in the Vault yet. */
export async function loadVapid(supabase: SupabaseClient): Promise<Vapid | null> {
  const { data, error } = await supabase.rpc('get_vapid_keys');
  if (error) {
    console.error('get_vapid_keys:', error.message);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.public_key || !row?.private_key) return null;
  return { publicKey: String(row.public_key), privateKey: String(row.private_key) };
}

/** Every device of these people. */
export async function devicesOf(supabase: SupabaseClient, userIds: string[]): Promise<Map<string, Device[]>> {
  const out = new Map<string, Device[]>();
  for (let i = 0; i < userIds.length; i += 100) {
    const { data, error } = await supabase
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth, fail_count')
      .in('user_id', userIds.slice(i, i + 100));
    if (error) throw new Error(`push_subscriptions: ${error.message}`);
    for (const d of (data || []) as Device[]) {
      if (!out.has(d.user_id)) out.set(d.user_id, []);
      out.get(d.user_id)!.push(d);
    }
  }
  return out;
}

export type SendResult = { sent: number; failed: number; removed: number; errors: string[] };

/** Sends one notice to each device; keeps push_subscriptions tidy. */
export async function sendToDevices(supabase: SupabaseClient, vapid: Vapid, devices: Device[], notice: Notice): Promise<SendResult> {
  const res: SendResult = { sent: 0, failed: 0, removed: 0, errors: [] };
  const payload = JSON.stringify(notice);
  for (const d of devices) {
    let status: number | null = null;
    let message = '';
    try {
      const r = await webpush.sendNotification(
        { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
        payload,
        { vapidDetails: { subject: CONTACT, publicKey: vapid.publicKey, privateKey: vapid.privateKey }, TTL: 12 * 60 * 60, urgency: 'normal' }
      );
      status = r.statusCode;
    } catch (e) {
      const err = e as { statusCode?: number; message?: string };
      status = typeof err.statusCode === 'number' ? err.statusCode : null;
      message = `${status ?? 'error'}: ${String(err.message || e).slice(0, 200)}`;
    }
    const action = afterSend(status, d.fail_count);
    if (action === 'ok') {
      res.sent++;
      await supabase.from('push_subscriptions').update({ last_success_at: new Date().toISOString(), fail_count: 0 }).eq('id', d.id);
    } else if (action === 'remove') {
      res.failed++;
      res.removed++;
      res.errors.push(message);
      await supabase.from('push_subscriptions').delete().eq('id', d.id);
    } else {
      res.failed++;
      res.errors.push(message);
      await supabase.from('push_subscriptions').update({ fail_count: (d.fail_count || 0) + 1 }).eq('id', d.id);
    }
  }
  return res;
}
