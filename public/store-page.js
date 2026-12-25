// The public store pages (/cashback/:slug, handover 25/12/2026): GA4, only
// with the visitor's analytics consent, the same record the site keeps
// (lib/observability.js, localStorage "snapgain.cookieConsent"). A file of
// its own because the site's Content-Security-Policy allows no inline
// script. It also hides a store logo that does not load. Events: store_page_view { slug }, and on the signup buttons
// public_route_signup_click { store, source: 'store_page' }.
(function () {
  'use strict';
  var meta = function (name) {
    var el = document.querySelector('meta[name="' + name + '"]');
    return el ? el.getAttribute('content') || '' : '';
  };
  var gaId = meta('sg-ga');
  var slug = meta('sg-store');

  function analyticsConsent() {
    var raw = null;
    try {
      raw = window.localStorage.getItem('snapgain.cookieConsent');
    } catch (e) {
      return false;
    }
    if (!raw) return false;
    if (raw === 'accepted') return true;
    if (raw === 'rejected') return false;
    try {
      var rec = JSON.parse(raw);
      return !!(rec && rec.analytics === true);
    } catch (e) {
      return false;
    }
  }

  // A store logo that does not load is hidden, so the initial under it
  // shows (no consent needed: this measures nothing).
  function dropBroken(img) {
    img.style.display = 'none';
  }
  Array.prototype.forEach.call(document.querySelectorAll('.logo img'), function (img) {
    if (img.complete && img.naturalWidth === 0) dropBroken(img);
    else img.addEventListener('error', function () { dropBroken(img); });
  });

  if (!gaId || !/^G-[A-Z0-9]+$/.test(gaId) || !analyticsConsent()) return;

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () {
    window.dataLayer.push(arguments);
  };
  window.gtag('consent', 'default', {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  });
  window.gtag('js', new Date());
  window.gtag('config', gaId, { anonymize_ip: true, cookie_flags: 'SameSite=None;Secure' });
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(gaId);
  document.head.appendChild(s);

  if (slug) window.gtag('event', 'store_page_view', { slug: slug });

  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[data-signup]') : null;
    if (!a) return;
    window.gtag('event', 'public_route_signup_click', { store: slug || null, source: 'store_page', transport_type: 'beacon' });
  });
})();
