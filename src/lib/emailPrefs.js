// The daily email's switches (handover 11/12/2026 (c); src 0057).
//
// One email a day, two sections, each with its own switch in
// user_notification_prefs:
//   * favourites_email_enabled: offers of every favourite store (it
//     replaces the boost email: boosts come first in it; the old
//     boost_email_enabled is written alongside until the change is done);
//   * student_email_enabled: student discounts, for "I'm a student" only.
// Since 17/12 (owner's decision, src 0061) the email is on for every
// account: a new account gets it unless the signup checkbox (ticked by
// default, clear to untick) is cleared; accounts made through Google get
// it too. Every email has a one-click switch-off link, and Settings has
// the switches. The notice below still shows to anyone with it off.
//
// Pure: tests/emailPrefs.test.js runs it under plain Node.

/** A user_notification_prefs row → the switches. Before 0057 only
 *  boost_email_enabled exists: it stands for the favourites email. */
export function emailPrefsFrom(row) {
  const r = row || {};
  const favourites =
    r.favourites_email_enabled === true || (r.favourites_email_enabled == null && r.boost_email_enabled === true);
  return {
    favourites,
    student: r.student_email_enabled === true,
    dismissedAt: r.daily_email_prompt_dismissed_at || null,
    exists: Boolean(row),
  };
}

/** Is any part of the daily email on for this user? */
export function dailyEmailOn(prefs, isStudent) {
  return Boolean(prefs?.favourites || (isStudent && prefs?.student));
}

/**
 * Show the "switch the daily email on" notice? Only to a user with the
 * email off, with at least one favourite or "I'm a student", who has not
 * closed it.
 */
export function shouldShowEmailPrompt({ prefs, favouritesCount = 0, isStudent = false }) {
  if (!prefs) return false; // still loading
  if (prefs.dismissedAt) return false;
  if (dailyEmailOn(prefs, isStudent)) return false;
  return favouritesCount > 0 || isStudent;
}

/** What "Turn it on" writes: favourites (and the old boost switch), and
 *  the student section for a student. */
export function turnOnPatch(isStudent) {
  return {
    favourites_email_enabled: true,
    boost_email_enabled: true,
    ...(isStudent ? { student_email_enabled: true } : {}),
  };
}

/** The favourites switch writes the old boost switch too. */
export function favouritesPatch(on) {
  return { favourites_email_enabled: Boolean(on), boost_email_enabled: Boolean(on) };
}

/** Everything off (Settings ?notifications=off, the old links). */
export const ALL_OFF = { favourites_email_enabled: false, boost_email_enabled: false, student_email_enabled: false };

/** The signup metadata for the checkbox (read by the 0061 trigger: the
 *  email is on unless daily_email is false, so an untick must say so). */
export function signupEmailMetadata(dailyEmail) {
  return { daily_email: Boolean(dailyEmail) };
}

/**
 * The onboarding's daily-email box (handover 17/12/2026, part C): the
 * PECR way to say no, shown to everyone, Google sign-ups included.
 * Ticked when the email is on; with no choice saved yet, ticked unless
 * the signup form said no (user_metadata.daily_email === false).
 */
export function onboardingEmailDefault(prefs, signupMetadata) {
  if (prefs?.exists) return Boolean(prefs.favourites);
  return signupMetadata?.daily_email !== false && signupMetadata?.daily_email !== 'false';
}

/** What the onboarding box writes, or null when nothing changes. Ticked:
 *  the email on (and the student section for a student); unticked: every
 *  email off. */
export function onboardingEmailPatch({ on, prefs, isStudent }) {
  if (!on) return prefs?.exists && !prefs.favourites && !prefs.student ? null : ALL_OFF;
  if (prefs?.exists && prefs.favourites && (!isStudent || prefs.student)) return null;
  return turnOnPatch(isStudent);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHAT = {
  favourites: 'favourites emails',
  student: 'student discount emails',
  all: 'all SnapGain emails',
};

/** An /email/unsubscribe link's query → { u, s, t, what } or null when it
 *  cannot be a real link (the server checks the signature). */
export function unsubscribeTarget(search) {
  const q = new URLSearchParams(search || '');
  const u = q.get('u') || '';
  const s = q.get('s') || '';
  const t = q.get('t') || '';
  if (!UUID.test(u) || !WHAT[s] || !/^[A-Za-z0-9_-]{20,}$/.test(t)) return null;
  return { u, s, t, what: WHAT[s] };
}
