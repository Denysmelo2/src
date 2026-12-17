// The daily email's switches on the site (handover 11/12/2026 (c)).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emailPrefsFrom, shouldShowEmailPrompt, turnOnPatch, favouritesPatch, signupEmailMetadata, unsubscribeTarget, ALL_OFF,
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
