// The daily email's switches on the site (handover 11/12/2026 (c)).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emailPrefsFrom, shouldShowEmailPrompt, turnOnPatch, favouritesPatch, signupEmailMetadata, unsubscribeTarget, ALL_OFF,
  onboardingEmailDefault, onboardingEmailPatch, emailChoice, choicePatch, EMAIL_CHOICES, dailyEmailOn,
} from '../src/lib/emailPrefs.js';

test('before 0057 the boost switch stands for the favourites email', () => {
  assert.equal(emailPrefsFrom({ boost_email_enabled: true }).favourites, true);
  assert.equal(emailPrefsFrom({ boost_email_enabled: true, favourites_email_enabled: false }).favourites, false);
  assert.equal(emailPrefsFrom(null).favourites, false);
  assert.equal(emailPrefsFrom(null).exists, false);
});

test('0066: the master switch and the scope; no row counts as on', () => {
  assert.equal(emailPrefsFrom(null).on, true);
  assert.equal(emailPrefsFrom({ daily_email_enabled: false, favourites_email_enabled: true }).on, false);
  assert.equal(emailPrefsFrom({ daily_email_enabled: true, favourites_email_enabled: false }).on, true);
  // Before 0066 is applied: favourites or student stands for it.
  assert.equal(emailPrefsFrom({ favourites_email_enabled: false, student_email_enabled: true }).on, true);
  assert.equal(emailPrefsFrom({ favourites_email_enabled: false }).on, false);
  assert.equal(emailPrefsFrom({ daily_email_scope: 'favourites' }).scope, 'favourites');
  assert.equal(emailPrefsFrom({ daily_email_scope: 'bogus' }).scope, 'all');
  assert.equal(dailyEmailOn(emailPrefsFrom(null)), true);
});

test('Settings\' three choices', () => {
  assert.deepEqual(EMAIL_CHOICES.map((c) => c.value), ['all', 'favourites', 'off']);
  assert.equal(EMAIL_CHOICES[0].label, 'Everything: boosts, top stores, strategies and tips');
  assert.equal(emailChoice(null), null);
  assert.equal(emailChoice(emailPrefsFrom(null)), 'all');
  assert.equal(emailChoice(emailPrefsFrom({ daily_email_enabled: true, daily_email_scope: 'favourites' })), 'favourites');
  assert.equal(emailChoice(emailPrefsFrom({ daily_email_enabled: false, daily_email_scope: 'favourites' })), 'off');
  assert.deepEqual(choicePatch('all'), { daily_email_enabled: true, daily_email_scope: 'all', favourites_email_enabled: true, boost_email_enabled: true });
  assert.deepEqual(choicePatch('favourites'), { daily_email_enabled: true, daily_email_scope: 'favourites', favourites_email_enabled: true, boost_email_enabled: true });
  assert.deepEqual(choicePatch('off'), ALL_OFF);
  // A choice never touches the student switch, except Off.
  assert.equal('student_email_enabled' in choicePatch('all'), false);
});

test('the notice: only with the email off and a favourite or "I\'m a student", until closed', () => {
  const off = emailPrefsFrom({ daily_email_enabled: false });
  assert.equal(shouldShowEmailPrompt({ prefs: off, favouritesCount: 2 }), true);
  assert.equal(shouldShowEmailPrompt({ prefs: off, isStudent: true }), true);
  assert.equal(shouldShowEmailPrompt({ prefs: off }), false);
  assert.equal(shouldShowEmailPrompt({ prefs: emailPrefsFrom({ favourites_email_enabled: true }), favouritesCount: 2 }), false);
  assert.equal(shouldShowEmailPrompt({ prefs: emailPrefsFrom({ daily_email_prompt_dismissed_at: '2026-12-12' }), favouritesCount: 2 }), false);
  assert.equal(shouldShowEmailPrompt({ prefs: emailPrefsFrom(null), favouritesCount: 2 }), false); // no row: on
  assert.equal(shouldShowEmailPrompt({ prefs: null, favouritesCount: 2 }), false);
});

test('what the switches write', () => {
  assert.deepEqual(turnOnPatch(false), { daily_email_enabled: true, favourites_email_enabled: true, boost_email_enabled: true });
  assert.deepEqual(turnOnPatch(true), { daily_email_enabled: true, favourites_email_enabled: true, boost_email_enabled: true, student_email_enabled: true });
  assert.deepEqual(favouritesPatch(false), { favourites_email_enabled: false, boost_email_enabled: false });
  assert.deepEqual(ALL_OFF, { daily_email_enabled: false, favourites_email_enabled: false, boost_email_enabled: false, student_email_enabled: false });
  assert.deepEqual(signupEmailMetadata(true), { daily_email: true });
  // 0061: the email is on by default, so an unticked box must send false.
  assert.deepEqual(signupEmailMetadata(false), { daily_email: false });
});

test('an /email/unsubscribe link', () => {
  const t = 'abcdefghijklmnopqrstuvwxyz0123456789_-AB';
  assert.deepEqual(unsubscribeTarget(`?u=0a1b2c3d-1111-4222-8333-444455556666&s=all&t=${t}`), {
    u: '0a1b2c3d-1111-4222-8333-444455556666', s: 'all', t, what: 'all SnapGain emails', alert: false,
  });
  assert.equal(unsubscribeTarget('?u=x&s=all&t=' + t), null);
  assert.equal(unsubscribeTarget('?u=0a1b2c3d-1111-4222-8333-444455556666&s=bogus&t=' + t), null);
  // "Turn off this alert" (0068).
  const a = 'alert:9a1b2c3d-1111-4222-8333-444455556666';
  assert.deepEqual(unsubscribeTarget(`?u=0a1b2c3d-1111-4222-8333-444455556666&s=${encodeURIComponent(a)}&t=${t}`), {
    u: '0a1b2c3d-1111-4222-8333-444455556666', s: a, t, what: 'this rate alert', alert: true,
  });
  assert.equal(unsubscribeTarget(`?u=0a1b2c3d-1111-4222-8333-444455556666&s=alert:nope&t=${t}`), null);
});

test('the onboarding box (handover 17/12 part C): ticked unless the email is off or the signup said no', () => {
  const on = emailPrefsFrom({ daily_email_enabled: true, favourites_email_enabled: true });
  const off = emailPrefsFrom({ daily_email_enabled: false, favourites_email_enabled: false });
  const none = emailPrefsFrom(null);
  assert.equal(onboardingEmailDefault(on, {}), true);
  assert.equal(onboardingEmailDefault(off, {}), false);
  assert.equal(onboardingEmailDefault(none, {}), true); // Google sign-up
  assert.equal(onboardingEmailDefault(none, { daily_email: false }), false); // unticked at signup
  // What it writes.
  assert.equal(onboardingEmailPatch({ on: true, prefs: on, isStudent: false }), null);
  assert.deepEqual(onboardingEmailPatch({ on: true, prefs: on, isStudent: true }), turnOnPatch(true));
  assert.equal(onboardingEmailPatch({ on: true, prefs: emailPrefsFrom({ daily_email_enabled: true, favourites_email_enabled: true, student_email_enabled: true }), isStudent: true }), null);
  // On with the favourites section off: ticking turns it back on.
  assert.deepEqual(onboardingEmailPatch({ on: true, prefs: emailPrefsFrom({ daily_email_enabled: true, favourites_email_enabled: false }), isStudent: false }), turnOnPatch(false));
  assert.deepEqual(onboardingEmailPatch({ on: true, prefs: none, isStudent: false }), turnOnPatch(false));
  assert.deepEqual(onboardingEmailPatch({ on: false, prefs: on, isStudent: false }), ALL_OFF);
  assert.deepEqual(onboardingEmailPatch({ on: false, prefs: none, isStudent: false }), ALL_OFF);
  assert.equal(onboardingEmailPatch({ on: false, prefs: off, isStudent: false }), null);
});
