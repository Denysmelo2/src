// The daily email's switches on the site (handover 11/12/2026 (c)).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emailPrefsFrom, shouldShowEmailPrompt, turnOnPatch, favouritesPatch, signupEmailMetadata, unsubscribeTarget, ALL_OFF,
  onboardingEmailDefault, onboardingEmailPatch,
} from '../src/lib/emailPrefs.js';

test('before 0057 the boost switch stands for the favourites email', () => {
  assert.equal(emailPrefsFrom({ boost_email_enabled: true }).favourites, true);
  assert.equal(emailPrefsFrom({ boost_email_enabled: true, favourites_email_enabled: false }).favourites, false);
  assert.equal(emailPrefsFrom(null).favourites, false);
  assert.equal(emailPrefsFrom(null).exists, false);
});

test('the notice: only with the email off and a favourite or "I\'m a student", until closed', () => {
  const off = emailPrefsFrom({});
  assert.equal(shouldShowEmailPrompt({ prefs: off, favouritesCount: 2 }), true);
  assert.equal(shouldShowEmailPrompt({ prefs: off, isStudent: true }), true);
  assert.equal(shouldShowEmailPrompt({ prefs: off }), false);
  assert.equal(shouldShowEmailPrompt({ prefs: emailPrefsFrom({ favourites_email_enabled: true }), favouritesCount: 2 }), false);
  assert.equal(shouldShowEmailPrompt({ prefs: emailPrefsFrom({ daily_email_prompt_dismissed_at: '2026-12-12' }), favouritesCount: 2 }), false);
  assert.equal(shouldShowEmailPrompt({ prefs: null, favouritesCount: 2 }), false);
});

test('what the switches write', () => {
  assert.deepEqual(turnOnPatch(false), { favourites_email_enabled: true, boost_email_enabled: true });
  assert.deepEqual(turnOnPatch(true), { favourites_email_enabled: true, boost_email_enabled: true, student_email_enabled: true });
  assert.deepEqual(favouritesPatch(false), { favourites_email_enabled: false, boost_email_enabled: false });
  assert.deepEqual(ALL_OFF, { favourites_email_enabled: false, boost_email_enabled: false, student_email_enabled: false });
  assert.deepEqual(signupEmailMetadata(true), { daily_email: true });
  // 0061: the email is on by default, so an unticked box must send false.
  assert.deepEqual(signupEmailMetadata(false), { daily_email: false });
});

test('an /email/unsubscribe link', () => {
  const t = 'abcdefghijklmnopqrstuvwxyz0123456789_-AB';
  assert.deepEqual(unsubscribeTarget(`?u=0a1b2c3d-1111-4222-8333-444455556666&s=all&t=${t}`), {
    u: '0a1b2c3d-1111-4222-8333-444455556666', s: 'all', t, what: 'all SnapGain emails',
  });
  assert.equal(unsubscribeTarget('?u=x&s=all&t=' + t), null);
  assert.equal(unsubscribeTarget('?u=0a1b2c3d-1111-4222-8333-444455556666&s=bogus&t=' + t), null);
});

test('the onboarding box (handover 17/12 part C): ticked unless the email is off or the signup said no', () => {
  const on = emailPrefsFrom({ favourites_email_enabled: true });
  const off = emailPrefsFrom({ favourites_email_enabled: false });
  const none = emailPrefsFrom(null);
  assert.equal(onboardingEmailDefault(on, {}), true);
  assert.equal(onboardingEmailDefault(off, {}), false);
  assert.equal(onboardingEmailDefault(none, {}), true); // Google sign-up
  assert.equal(onboardingEmailDefault(none, { daily_email: false }), false); // unticked at signup
  // What it writes.
  assert.equal(onboardingEmailPatch({ on: true, prefs: on, isStudent: false }), null);
  assert.deepEqual(onboardingEmailPatch({ on: true, prefs: on, isStudent: true }), turnOnPatch(true));
  assert.equal(onboardingEmailPatch({ on: true, prefs: emailPrefsFrom({ favourites_email_enabled: true, student_email_enabled: true }), isStudent: true }), null);
  assert.deepEqual(onboardingEmailPatch({ on: true, prefs: none, isStudent: false }), turnOnPatch(false));
  assert.deepEqual(onboardingEmailPatch({ on: false, prefs: on, isStudent: false }), ALL_OFF);
  assert.deepEqual(onboardingEmailPatch({ on: false, prefs: none, isStudent: false }), ALL_OFF);
  assert.equal(onboardingEmailPatch({ on: false, prefs: off, isStudent: false }), null);
});
