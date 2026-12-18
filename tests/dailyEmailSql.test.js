// Migration 0066 (the daily email for everyone) on a real Postgres: who is on
// the list, what the sign-up trigger writes, the scope and the tips
// (handover 17/12/2026 (b), item 1: "a Google account with no daily_email
// in its metadata appears in list_daily_email_recipients()").
//
// Runs only when PG_TEST_URL points at a Postgres server where this user
// may create databases, e.g.
//   PG_TEST_URL=postgres://postgres@localhost:5432/postgres npm test
// It makes its own throwaway database and drops it at the end. Without
// PG_TEST_URL it is skipped.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const BASE = process.env.PG_TEST_URL;
const MIGRATION = readFileSync(new URL('../supabase/migrations/0066_daily_email_for_everyone.sql', import.meta.url), 'utf8');
const DB = `sg_daily_email_test_${process.pid}`;

const urlFor = (db) => {
  const u = new URL(BASE);
  u.pathname = `/${db}`;
  return u.toString();
};

/** Runs SQL with psql; returns the rows as arrays of strings. */
function sql(text, { url = urlFor(DB), role } = {}) {
  const body = role ? `set role ${role};\n${text}` : text;
  const out = execFileSync('psql', [url, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '\t'], {
    input: body,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return out
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t'));
}

const id = (k) => `00000000-0000-0000-0000-0000000000${k}`;
const FAV_ON = id('01'); // favourites on, student off
const ALL_OFF = id('02'); // switched everything off before 0066
const STUDENT_ONLY = id('03'); // only the student section on
const GOOGLE_NO_ROW = id('04'); // the trigger failed: no row, no metadata
const DECLINED_NO_ROW = id('05'); // unticked the box at sign-up (0061: no row)
const UNCONFIRMED = id('06');
const PRO = id('07'); // a subscriber, with a row

// The tables as they are in production before 0066 (0057, 0061), cut down
// to the columns the migration and the list read.
const SCHEMA = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz,
  raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create table public.user_profiles (user_id uuid primary key, is_student boolean default false,
  subscription_status text, trial_end timestamptz, role text);
create table public.user_notification_prefs (
  user_id uuid primary key,
  boost_email_enabled boolean not null default false,
  boost_email_last_sent_at timestamptz,
  updated_at timestamptz default now(),
  favourites_email_enabled boolean not null default false,
  student_email_enabled boolean not null default false,
  daily_email_last_sent_at timestamptz,
  daily_email_prompt_dismissed_at timestamptz
);
-- 0061's trigger function, replaced by 0066.
create function public.handle_new_user_email_prefs() returns trigger language plpgsql security definer
set search_path to 'public' as $f$ begin return new; end $f$;
create trigger on_auth_user_created_email_prefs after insert on auth.users
  for each row execute function public.handle_new_user_email_prefs();
create function public.list_daily_email_recipients() returns table (user_id uuid) language sql as $f$ select null::uuid $f$;
grant usage on schema public to anon, authenticated, service_role;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('${FAV_ON}', 'a@example.test', now(), '{}'),
  ('${ALL_OFF}', 'b@example.test', now(), '{}'),
  ('${STUDENT_ONLY}', 'c@example.test', now(), '{"is_student":"true"}'),
  ('${GOOGLE_NO_ROW}', 'd@example.test', now(), '{"full_name":"Google Person","provider":"google"}'),
  ('${DECLINED_NO_ROW}', 'e@example.test', now(), '{"daily_email":"false"}'),
  ('${UNCONFIRMED}', 'f@example.test', null, '{}'),
  ('${PRO}', 'g@example.test', now(), '{}');
insert into public.user_notification_prefs (user_id, favourites_email_enabled, student_email_enabled, boost_email_enabled) values
  ('${FAV_ON}', true, false, true),
  ('${ALL_OFF}', false, false, false),
  ('${STUDENT_ONLY}', false, true, false),
  ('${UNCONFIRMED}', true, false, true),
  ('${PRO}', true, false, true);
insert into public.user_profiles (user_id, is_student, subscription_status) values
  ('${STUDENT_ONLY}', true, null),
  ('${PRO}', false, 'active');
`;

const enabled = Boolean(BASE);
const skip = !enabled && 'PG_TEST_URL not set';

before(() => {
  if (!enabled) return;
  sql(`drop database if exists ${DB}; create database ${DB};`, { url: BASE });
  sql(SCHEMA);
  sql(MIGRATION);
  sql(MIGRATION); // a second run changes nothing
});

after(() => {
  if (enabled) sql(`drop database if exists ${DB};`, { url: BASE });
});

/** { user_id: { favourites_on, student_on, scope, has_prefs, can_see_pro, name } } */
function list() {
  const rows = sql(
    `select user_id, favourites_on, student_on, scope, has_prefs, can_see_pro, coalesce(name, '') from public.list_daily_email_recipients();`,
    { role: 'service_role' }
  );
  return Object.fromEntries(
    rows.map(([u, fav, stu, scope, has, pro, name]) => [u, { favourites_on: fav === 't', student_on: stu === 't', scope, has_prefs: has === 't', can_see_pro: pro === 't', name }])
  );
}

test('backfill: the master switch copies today\'s state (favourites or student on)', { skip }, () => {
  const rows = Object.fromEntries(sql(`select user_id, daily_email_enabled, daily_email_scope from public.user_notification_prefs;`).map(([u, d, s]) => [u, [d, s]]));
  assert.deepEqual(rows[FAV_ON], ['t', 'all']);
  assert.deepEqual(rows[ALL_OFF], ['f', 'all']);
  assert.deepEqual(rows[STUDENT_ONLY], ['t', 'all']);
});

test('the list: a Google account with no row is in, an explicit no is out', { skip }, () => {
  const l = list();
  assert.deepEqual(Object.keys(l).sort(), [FAV_ON, STUDENT_ONLY, GOOGLE_NO_ROW, PRO].sort());
  assert.deepEqual(l[GOOGLE_NO_ROW], { favourites_on: true, student_on: false, scope: 'all', has_prefs: false, can_see_pro: false, name: 'Google Person' });
  assert.equal(l[FAV_ON].has_prefs, true);
  assert.equal(l[STUDENT_ONLY].student_on, true);
  assert.equal(l[STUDENT_ONLY].favourites_on, false);
  assert.equal(l[PRO].can_see_pro, true);
});

test('the sign-up trigger always writes a row: on by default, off when the box was unticked', { skip }, () => {
  const G = id('11'), D = id('12'), S = id('13');
  sql(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
         ('${G}', 'g2@example.test', now(), '{"provider":"google"}'),
         ('${D}', 'd2@example.test', now(), '{"daily_email":"false","is_student":"true"}'),
         ('${S}', 's2@example.test', now(), '{"is_student":"true"}');`);
  const rows = Object.fromEntries(
    sql(`select user_id, daily_email_enabled, favourites_email_enabled, boost_email_enabled, student_email_enabled, daily_email_scope
           from public.user_notification_prefs where user_id in ('${G}', '${D}', '${S}');`).map(([u, ...r]) => [u, r])
  );
  assert.deepEqual(rows[G], ['t', 't', 't', 'f', 'all']);
  assert.deepEqual(rows[D], ['f', 'f', 'f', 'f', 'all']);
  assert.deepEqual(rows[S], ['t', 't', 't', 't', 'all']);
  const l = list();
  assert.ok(l[G] && l[S]);
  assert.equal(l[D], undefined);
});

test('an upsert made later (Settings, the digest) leaves every section on', { skip }, () => {
  sql(`insert into public.user_notification_prefs (user_id, daily_email_last_sent_at) values ('${GOOGLE_NO_ROW}', now());`);
  assert.deepEqual(sql(`select daily_email_enabled, favourites_email_enabled, boost_email_enabled, daily_email_scope from public.user_notification_prefs where user_id = '${GOOGLE_NO_ROW}';`)[0], ['t', 't', 't', 'all']);
  assert.equal(list()[GOOGLE_NO_ROW].has_prefs, true);
});

test('the master switch and the scope', { skip }, () => {
  sql(`update public.user_notification_prefs set daily_email_scope = 'favourites' where user_id = '${FAV_ON}';`);
  assert.equal(list()[FAV_ON].scope, 'favourites');
  assert.throws(() => sql(`update public.user_notification_prefs set daily_email_scope = 'top' where user_id = '${FAV_ON}';`), /daily_email_scope_check/);
  // Off is off, whatever the sections say.
  sql(`update public.user_notification_prefs set daily_email_enabled = false where user_id = '${FAV_ON}';`);
  assert.equal(list()[FAV_ON], undefined);
  assert.throws(() => sql(`update public.user_notification_prefs set daily_email_enabled = null where user_id = '${FAV_ON}';`), /null/);
});

test('only the service role reads the list and the tips', { skip }, () => {
  assert.throws(() => sql(`select * from public.list_daily_email_recipients();`, { role: 'authenticated' }), /permission denied/);
  assert.throws(() => sql(`select * from public.email_tips;`, { role: 'authenticated' }), /permission denied/);
  assert.throws(() => sql(`select * from public.email_tips;`, { role: 'anon' }), /permission denied/);
  const days = sql(`select day from public.email_tips order by day;`, { role: 'service_role' }).map(([d]) => Number(d));
  assert.ok(days.length >= 14 && days.length <= 21, `${days.length} tips`);
  assert.deepEqual(days, days.map((_, i) => i + 1)); // 1..n, no gaps
});
