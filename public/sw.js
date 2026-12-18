// SnapGain service worker (handover 18/12/2026 (e); src 0070).
//
// Four jobs, nothing else:
//   1. push: show the notice push-notify / rate-alerts sent
//      ({ title, body, url, tag });
//   2. notificationclick: open (or focus) the site at that url;
//   3. a simple offline page when a page can't load;
//   4. the number on the app icon (handover 18/12/2026 (h)): how many
//      SnapGain notices are waiting. Opening the app clears it.
// No rate, no Supabase response and no app file is cached: an old rate
// shown as today's is worse than "you're offline". Only offline.html and
// its icon are kept.

const CACHE = 'snapgain-offline-v1';
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll([OFFLINE_URL, '/icons/icon-192.png'])).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Page loads only: straight to the network; the offline page when it fails.
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).catch(() => caches.open(CACHE).then((c) => c.match(OFFLINE_URL)))
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'SnapGain';
  const tag = data.tag || 'snapgain';
  event.waitUntil(
    self.registration
      .showNotification(title, {
        body: data.body || '',
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag,
        renotify: Boolean(data.tag),
        data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/alerts' },
      })
      .then(() => badgeAfterPush(tag))
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.url) || '/alerts';
  const target = new URL(path, self.location.origin).href;
  const opened = self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const client of list) {
      if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
        return client
          .focus()
          .then((c) => c.navigate(target))
          .catch(() => self.clients.openWindow(target));
      }
    }
    return self.clients.openWindow(target);
  });
  event.waitUntil(Promise.all([opened, badgeAfterClick(event.notification.tag)]));
});

// The app tells us it is open (src/lib/pwa.js): nothing is waiting any more.
self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'app-open') return;
  event.waitUntil(badgeAfterOpen());
});

// --- The number on the app icon (Badging API) -------------------------------
//
// The tray is the truth: a notice with the same tag replaces the old one, so
// the number is how many SnapGain notices are still there. iOS may not list
// delivered notices (getNotifications() comes back empty right after
// showNotification); then we count the tags that arrived since the app was
// last opened, kept in IndexedDB. Opening the app clears both.
// No Badging API (or any error): the notice still shows, just no number.

const BADGE_DB = 'snapgain-badge';
const BADGE_KEY = 'tags';
const BADGE_MAX_TAGS = 99;
let badgeMemory = []; // only when IndexedDB isn't there
let badgeQueue = Promise.resolve(); // push, click and open run one at a time

/** Tags waiting -> with this one. The same tag twice counts once. */
function addBadgeTag(tags, tag) {
  const list = Array.isArray(tags) ? tags.filter((t) => typeof t === 'string') : [];
  if (!tag || list.includes(tag)) return list;
  return list.concat([tag]).slice(-BADGE_MAX_TAGS);
}

/** Tags waiting -> without this one (the notice that was tapped). */
function removeBadgeTag(tags, tag) {
  const list = Array.isArray(tags) ? tags.filter((t) => typeof t === 'string') : [];
  return list.filter((t) => t !== tag);
}

/** The number to show: the tray when it lists anything, else our own tags. */
function badgeNumber(trayCount, tags) {
  const tray = Number.isFinite(trayCount) && trayCount > 0 ? Math.floor(trayCount) : 0;
  if (tray > 0) return tray;
  return Array.isArray(tags) ? tags.length : 0;
}

function badgeQueued(fn) {
  const run = badgeQueue.then(fn, fn);
  badgeQueue = run.catch(() => {});
  return badgeQueue;
}

function openBadgeDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(BADGE_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readBadgeTags() {
  if (typeof indexedDB === 'undefined') return badgeMemory;
  const db = await openBadgeDb();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction('kv').objectStore('kv').get(BADGE_KEY);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function writeBadgeTags(tags) {
  if (typeof indexedDB === 'undefined') {
    badgeMemory = tags;
    return;
  }
  const db = await openBadgeDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(tags, BADGE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** SnapGain notices still in the tray, leaving out the one just tapped. */
async function trayCount(leaveOut) {
  try {
    const list = await self.registration.getNotifications();
    return list.filter((n) => !leaveOut || n.tag !== leaveOut).length;
  } catch (e) {
    return 0;
  }
}

async function setBadge(n) {
  const nav = self.navigator;
  if (!nav) return;
  try {
    if (n > 0 && typeof nav.setAppBadge === 'function') await nav.setAppBadge(n);
    else if (n <= 0 && typeof nav.clearAppBadge === 'function') await nav.clearAppBadge();
  } catch (e) {
    // No number on this device; the notice itself still showed.
  }
}

function badgeAfterPush(tag) {
  return badgeQueued(async () => {
    let tags = [tag];
    try {
      tags = addBadgeTag(await readBadgeTags(), tag);
      await writeBadgeTags(tags);
    } catch (e) {
      // IndexedDB failed: count this notice at least.
    }
    await setBadge(badgeNumber(await trayCount(), tags));
  });
}

function badgeAfterClick(tag) {
  return badgeQueued(async () => {
    let tags = [];
    try {
      tags = removeBadgeTag(await readBadgeTags(), tag);
      await writeBadgeTags(tags);
    } catch (e) {
      // keep going with the tray alone
    }
    await setBadge(badgeNumber(await trayCount(tag), tags));
  });
}

function badgeAfterOpen() {
  return badgeQueued(async () => {
    try {
      await writeBadgeTags([]);
    } catch (e) {
      // nothing kept to clear
    }
    await setBadge(0);
  });
}
