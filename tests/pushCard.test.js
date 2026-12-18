// "Get alerts on your phone" (handover 18/12/2026 (e)): the card's states
// (iPhone installed or not, permission denied, supported or not) and the
// helpers that turn a browser subscription into a push_subscriptions row.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/aliasLoader.mjs', import.meta.url);
const { pushCardState, isIosDevice, deviceName, urlBase64ToUint8Array, subscriptionRow, pushClickFrom } = await import('../src/lib/pushState.js');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

test('iPhone not on the Home Screen: the steps, whatever else', () => {
  assert.equal(pushCardState({ supported: false, ios: true, standalone: false, permission: 'default', subscribed: false }), 'ios_install');
  assert.equal(pushCardState({ supported: true, ios: true, standalone: false, permission: 'granted', subscribed: true }), 'ios_install');
});

test('iPhone on the Home Screen: can turn on; on; denied', () => {
  assert.equal(pushCardState({ supported: true, ios: true, standalone: true, permission: 'default', subscribed: false }), 'off');
  assert.equal(pushCardState({ supported: true, ios: true, standalone: true, permission: 'granted', subscribed: true }), 'on');
  assert.equal(pushCardState({ supported: true, ios: true, standalone: true, permission: 'denied', subscribed: false }), 'denied');
  // Old iOS (before 16.4) on the Home Screen: no push.
  assert.equal(pushCardState({ supported: false, ios: true, standalone: true, permission: 'default', subscribed: false }), 'unsupported');
});

test('Android / computer: supported or not, denied, on, and granted without a subscription', () => {
  assert.equal(pushCardState({ supported: false, ios: false, standalone: false, permission: 'default', subscribed: false }), 'unsupported');
  assert.equal(pushCardState({ supported: true, ios: false, standalone: false, permission: 'default', subscribed: false }), 'off');
  assert.equal(pushCardState({ supported: true, ios: false, standalone: false, permission: 'denied', subscribed: true }), 'denied');
  assert.equal(pushCardState({ supported: true, ios: false, standalone: true, permission: 'granted', subscribed: true }), 'on');
  assert.equal(pushCardState({ supported: true, ios: false, standalone: false, permission: 'granted', subscribed: false }), 'off');
});

test('iPhone and iPad (which says Macintosh) are iOS; Android and a Mac are not', () => {
  assert.equal(isIosDevice(IPHONE, 5, 'iPhone'), true);
  assert.equal(isIosDevice(IPAD_DESKTOP, 5, 'MacIntel'), true);
  assert.equal(isIosDevice(IPAD_DESKTOP, 0, 'MacIntel'), false);
  assert.equal(isIosDevice(ANDROID, 5, 'Linux armv8l'), false);
  assert.equal(deviceName(IPHONE), 'iPhone');
  assert.equal(deviceName(ANDROID), 'Android');
});

test('the VAPID key and the subscription row', () => {
  const key = Buffer.from(Uint8Array.from({ length: 65 }, (_, i) => (i * 7) % 256)).toString('base64url');
  assert.deepEqual([...urlBase64ToUint8Array(key)], Array.from({ length: 65 }, (_, i) => (i * 7) % 256));
  const json = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BPub', auth: 'Auth' } };
  assert.deepEqual(subscriptionRow('u1', json, ANDROID), { user_id: 'u1', endpoint: json.endpoint, p256dh: 'BPub', auth: 'Auth', user_agent: ANDROID });
  assert.equal(subscriptionRow('u1', { ...json, endpoint: 'http://insecure' }, ANDROID), null);
  assert.equal(subscriptionRow('u1', { endpoint: json.endpoint, keys: {} }, ANDROID), null);
  assert.equal(subscriptionRow(null, json, ANDROID), null);
});

test('a tap on a notice is counted from ?from=push…', () => {
  assert.equal(pushClickFrom('?from=push'), 'push');
  assert.equal(pushClickFrom('?from=push_rate_alert'), 'push_rate_alert');
  assert.equal(pushClickFrom('?from=rate_alert'), null);
  assert.equal(pushClickFrom('?from=pushy'), null);
  assert.equal(pushClickFrom(''), null);
});
