// The installed app (handover 18/12/2026 (e)): the service worker, the
// Android/Chrome install prompt, "installed?" and the GA4 events for
// installs and taps on notices.

import { trackEvent } from '@/lib/observability';
import { isIosDevice, pushClickFrom } from '@/lib/pushState';

let deferredPrompt = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn(Boolean(deferredPrompt)));

/** Running as the installed app (Home Screen / app window). */
export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);
}

export function isIos() {
  if (typeof navigator === 'undefined') return false;
  return isIosDevice(navigator.userAgent, navigator.maxTouchPoints || 0, navigator.platform || '');
}

/** This browser can do Web Push. */
export function pushSupported() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** Called once from main.jsx. */
export function initPwa() {
  if (typeof window === 'undefined') return;
  // Chrome fires this early: keep it for the "Install the app" button.
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notify();
    trackEvent('pwa_installed', {});
  });
  // The service worker: production only (Vite's dev server has no /sw.js).
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
  // Opening the app clears the number on its icon (handover 18/12/2026 (h)).
  clearWaitingNotices();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') clearWaitingNotices();
  });
  const from = pushClickFrom(window.location.search);
  if (from) trackEvent('push_click', { kind: from });
  if (/[?&]source=pwa(&|$)/.test(window.location.search)) trackEvent('pwa_open', {});
}

/** The app is open: no number on the icon, no SnapGain notice left in the
 *  tray, and the service worker forgets the ones it counted (iOS keeps that
 *  count itself, see public/sw.js). Quiet where any of it isn't supported. */
export function clearWaitingNotices() {
  if (typeof navigator === 'undefined') return;
  try {
    navigator.clearAppBadge?.()?.catch?.(() => {});
  } catch (e) {
    // no Badging API
  }
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .getRegistration()
    .then((reg) => {
      if (!reg) return;
      reg.active?.postMessage({ type: 'app-open' });
      if (typeof reg.getNotifications !== 'function') return;
      return reg.getNotifications().then((list) => list.forEach((n) => n.close()));
    })
    .catch(() => {});
}

/** Subscribe to "can show the install button" changes. -> unsubscribe */
export function onInstallAvailable(fn) {
  listeners.add(fn);
  fn(Boolean(deferredPrompt));
  return () => listeners.delete(fn);
}

/** Shows Chrome's install dialog. -> 'accepted' | 'dismissed' | null */
export async function promptInstall() {
  if (!deferredPrompt) return null;
  const e = deferredPrompt;
  deferredPrompt = null;
  notify();
  trackEvent('pwa_install_click', {});
  await e.prompt();
  const choice = await e.userChoice.catch(() => null);
  return choice?.outcome || null;
}
