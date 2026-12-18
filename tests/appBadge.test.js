// The number on the app icon (handover 18/12/2026 (h)). public/sw.js is a
// plain service worker (not bundled), so it runs here in a sandbox with a fake
// `self`: a tray that either lists its notices (Android/Chrome) or comes back
// empty (what some iOS versions do), and a spy on setAppBadge/clearAppBadge.
// IndexedDB isn't in the sandbox, so sw.js keeps its tags in memory.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SW = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

function loadSw({ trayLists = true } = {}) {
  const handlers = {};
  const tray = new Map(); // tag -> notice
  const badges = []; // every number set; 0 = cleared
  const sandbox = {
    URL,
    Promise,
    console,
    addEventListener: (type, fn) => {
      handlers[type] = fn;
    },
    location: { origin: 'https://snapgain.test' },
    registration: {
      showNotification: async (title, opts) => {
        tray.set(opts.tag, { title, ...opts, close: () => tray.delete(opts.tag) });
      },
      getNotifications: async () => (trayLists ? [...tray.values()] : []),
    },
    navigator: {
      setAppBadge: async (n) => badges.push(n),
      clearAppBadge: async () => badges.push(0),
    },
    clients: {
      matchAll: async () => [],
      openWindow: async () => null,
    },
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SW, sandbox);

  const fire = async (type, event) => {
    const waits = [];
    handlers[type]({ ...event, waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
  };
  return {
    sw: sandbox,
    tray,
    badges,
    last: () => badges[badges.length - 1],
    push: (data) => fire('push', { data: { json: () => data } }),
    click: (tag) => fire('notificationclick', { notification: tray.get(tag) || { tag, data: {}, close() {} } }),
    // What src/lib/pwa.js clearWaitingNotices() does when the app opens:
    // close the notices left in the tray, then tell the service worker.
    open: () => {
      for (const n of [...tray.values()]) n.close();
      return fire('message', { data: { type: 'app-open' } });
    },
    message: (data) => fire('message', { data }),
  };
}

// --- the counting rules (pure functions in sw.js) ---

test('a new tag adds one', () => {
  const { sw } = loadSw();
  assert.deepEqual(Array.from(sw.addBadgeTag([], 'test-1')), ['test-1']);
  assert.deepEqual(Array.from(sw.addBadgeTag(['test-1'], 'test-2')), ['test-1', 'test-2']);
});

test('the same tag twice counts once (the new notice replaces the old one)', () => {
  const { sw } = loadSw();
  assert.deepEqual(Array.from(sw.addBadgeTag(['boost'], 'boost')), ['boost']);
});

test('the tray wins when it lists notices; our tags when it comes back empty', () => {
  const { sw } = loadSw();
  assert.equal(sw.badgeNumber(3, ['a']), 3);
  assert.equal(sw.badgeNumber(0, ['a', 'b']), 2);
  assert.equal(sw.badgeNumber(0, []), 0);
  assert.equal(sw.badgeNumber(undefined, null), 0);
});

test('a tapped notice leaves the count', () => {
  const { sw } = loadSw();
  assert.deepEqual(Array.from(sw.removeBadgeTag(['a', 'b'], 'a')), ['b']);
  assert.deepEqual(Array.from(sw.removeBadgeTag(undefined, 'a')), []);
});

test('the kept tags never grow past 99', () => {
  const { sw } = loadSw();
  let tags = [];
  for (let i = 0; i < 150; i += 1) tags = sw.addBadgeTag(tags, `t${i}`);
  assert.equal(tags.length, 99);
  assert.equal(tags[98], 't149');
});

// --- the service worker end to end ---

for (const trayLists of [true, false]) {
  const where = trayLists ? 'tray lists notices' : 'tray comes back empty (iOS)';

  test(`two tests with different tags show 2; opening the app clears it (${where})`, async () => {
    const app = loadSw({ trayLists });
    await app.push({ title: 'SnapGain alerts are on', tag: 'test-1', url: '/alerts?from=push_test' });
    assert.equal(app.last(), 1);
    await app.push({ title: 'SnapGain alerts are on', tag: 'test-2', url: '/alerts?from=push_test' });
    assert.equal(app.last(), 2);
    await app.open();
    assert.equal(app.last(), 0);
    await app.push({ title: 'Boost', tag: 'boost' });
    assert.equal(app.last(), 1, 'counting starts again from zero after the app was opened');
  });

  test(`the same tag twice stays at 1 (${where})`, async () => {
    const app = loadSw({ trayLists });
    await app.push({ title: 'Boost', tag: 'boost' });
    await app.push({ title: 'Boost again', tag: 'boost' });
    assert.equal(app.last(), 1);
  });

  test(`tapping one of two notices leaves 1 (${where})`, async () => {
    const app = loadSw({ trayLists });
    await app.push({ title: 'A', tag: 'a' });
    await app.push({ title: 'B', tag: 'b' });
    await app.click('a');
    assert.equal(app.last(), 1);
    await app.click('b');
    assert.equal(app.last(), 0);
  });
}

test('a notice with no tag still counts (as "snapgain")', async () => {
  const app = loadSw({ trayLists: false });
  await app.push({ title: 'Hello' });
  assert.equal(app.last(), 1);
  assert.ok(app.tray.has('snapgain'));
});

test('no Badging API: the notice still shows, nothing breaks', async () => {
  const app = loadSw();
  app.sw.navigator = {};
  await app.push({ title: 'A', tag: 'a' });
  assert.equal(app.tray.size, 1);
  assert.deepEqual(app.badges, []);
  await app.open();
});

test('setAppBadge throwing does not fail the push', async () => {
  const app = loadSw();
  app.sw.navigator.setAppBadge = async () => {
    throw new Error('not allowed');
  };
  await app.push({ title: 'A', tag: 'a' });
  assert.equal(app.tray.size, 1);
});

test('other messages to the service worker are ignored', async () => {
  const app = loadSw();
  await app.push({ title: 'A', tag: 'a' });
  const before = app.badges.length;
  await app.message({ type: 'other' });
  await app.message(null);
  assert.equal(app.badges.length, before);
  assert.equal(app.last(), 1);
});
