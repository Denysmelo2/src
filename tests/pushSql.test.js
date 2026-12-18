// Migration 0070 (push notifications) on a real Postgres, with made-up
// users and devices (handover 18/12/2026 (e)).
//
// Runs only when PG_TEST_URL points at a Postgres server where this user
// may create databases (see tests/rateAlertsSql.test.js). Without it, it
// is skipped.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const BASE = process.env.PG_TEST_URL;
const MIGRATION = readFileSync(new URL('../supabase/migrations/0070_push_subscriptions.sql', import.meta.url), 'utf8');
const DB = `sg_push_test_${process.pid}`;

const urlFor = (db) => {
  const u = new URL(BASE);
  u.pathname = `/${db}`;
  return u.toString();
};

function sql(text, { url = urlFor(DB), user } = {}) {
  const body = user
    ? `set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);\n${text}`
    : text;
  let out;
  try {
    out = execFileSync('psql', [url, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '\t'], {
      input: body,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (e) {
    throw new Error(String(e.stderr || e.message));
  }
  return out
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t'))
    .filter((r) => !(user && r.length === 1 && r[0] === user));
}

const FREE = '00000000-0000-0000-0000-0000000000f1';
const PRO = '00000000-0000-0000-0000-0000000000a1';
const OTHER = '00000000-0000-0000-0000-0000000000f2';

const SCHEMA = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
create table public.user_profiles (user_id uuid, subscription_status text, trial_end timestamptz, role text);
create table public.user_notification_prefs (user_id uuid primary key, daily_email_enabled boolean default true);
grant usage on schema public to anon, authenticated, service_role;
`;

const FIXTURES = `
insert into auth.users values ('${FREE}', 'free@example.test'), ('${PRO}', 'pro@example.test'), ('${OTHER}', 'other@example.test');
insert into public.user_profiles values ('${FREE}', null, null, 'user'), ('${PRO}', 'active', null, 'user');
insert into public.user_notification_prefs (user_id) values ('${PRO}');
insert into vault.decrypted_secrets values ('vapid_public_key', 'BPUBLIC-not-real'), ('vapid_private_key', 'private-not-real'), ('service_role_key', 'x');
`;

const enabled = Boolean(BASE);
const skip = !enabled && 'PG_TEST_URL not set';

before(() => {
  if (!enabled) return;
  sql(`drop database if exists ${DB}; create database ${DB};`, { url: BASE });
  sql(SCHEMA);
  sql(MIGRATION);
  sql(MIGRATION); // a second run changes nothing
  sql(FIXTURES);
});

after(() => {
  if (enabled) sql(`drop database if exists ${DB};`, { url: BASE });
});

const add = (user, n, ua = 'Mozilla/5.0 (iPhone)') =>
  sql(`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
       values ('${user}', 'https://push.example.test/${user}/${n}', 'BKey${n}', 'auth${n}', '${ua}') returning id;`, { user })[0][0];

test('a person adds their devices; up to 10', { skip }, () => {
  for (let i = 0; i < 10; i++) add(FREE, i);
  assert.throws(() => add(FREE, 10), /You have 10 devices with alerts on/);
  assert.deepEqual(sql(`select count(*) from public.push_subscriptions where user_id = '${FREE}';`), [['10']]);
  sql(`delete from public.push_subscriptions where user_id = '${FREE}' and endpoint <> 'https://push.example.test/${FREE}/0';`, { user: FREE });
  assert.deepEqual(sql(`select count(*) from public.push_subscriptions where user_id = '${FREE}';`), [['1']]);
});

test('the same device subscribing again replaces its row, even under another account', { skip }, () => {
  add(FREE, 0);
  assert.deepEqual(sql(`select count(*) from public.push_subscriptions where endpoint = 'https://push.example.test/${FREE}/0';`), [['1']]);
  sql(`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ('${PRO}', 'https://push.example.test/${FREE}/0', 'k', 'a');`, { user: PRO });
  assert.deepEqual(sql(`select user_id from public.push_subscriptions where endpoint = 'https://push.example.test/${FREE}/0';`), [[PRO]]);
  sql(`delete from public.push_subscriptions where user_id = '${PRO}';`, { user: PRO });
  add(FREE, 0);
});

test('RLS: nobody sees or removes another person\'s device; anon sees nothing; no one adds for someone else', { skip }, () => {
  add(PRO, 'a');
  assert.deepEqual(sql(`select count(*) from public.push_subscriptions;`, { user: OTHER }), [['0']]);
  assert.deepEqual(sql(`select count(*) from public.push_subscriptions;`, { user: FREE }), [['1']]);
  sql(`delete from public.push_subscriptions where user_id = '${PRO}';`, { user: OTHER });
  assert.deepEqual(sql(`select count(*) from public.push_subscriptions where user_id = '${PRO}';`), [['1']]);
  assert.throws(
    () => sql(`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ('${FREE}', 'https://push.example.test/sneaky', 'k', 'a');`, { user: OTHER }),
    /your own account/
  );
  assert.throws(() => sql(`set role anon; select count(*) from public.push_subscriptions;`), /permission denied/);
});

test('people cannot change a device (fail_count, last_success_at are the function\'s); only https endpoints', { skip }, () => {
  assert.throws(() => sql(`update public.push_subscriptions set fail_count = 0;`, { user: FREE }), /permission denied/);
  assert.throws(
    () => sql(`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, fail_count) values ('${FREE}', 'https://push.example.test/z', 'k', 'a', 3);`, { user: FREE }),
    /permission denied/
  );
  assert.throws(
    () => sql(`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ('${FREE}', 'http://push.example.test/z', 'k', 'a');`, { user: FREE }),
    /check constraint/
  );
});

test('the two switches: on by default; each person sets their own', { skip }, () => {
  assert.deepEqual(sql(`select push_boost_enabled, push_rate_alert_enabled from public.user_notification_prefs where user_id = '${PRO}';`), [['t', 't']]);
});

test('get_vapid_keys: the Vault keys, service role only', { skip }, () => {
  assert.deepEqual(sql(`select public_key, private_key from public.get_vapid_keys();`), [['BPUBLIC-not-real', 'private-not-real']]);
  assert.throws(() => sql(`select * from public.get_vapid_keys();`, { user: FREE }), /permission denied/);
  assert.throws(() => sql(`set role anon; select * from public.get_vapid_keys();`), /permission denied/);
});

test('list_push_users: people with a device, the Pro rule and the switches; service role only', { skip }, () => {
  sql(`update public.user_notification_prefs set push_boost_enabled = false where user_id = '${PRO}';`);
  const rows = sql(`select user_id, can_see_pro, boost_on, rate_alert_on, devices from public.list_push_users();`);
  assert.deepEqual(rows, [
    [PRO, 't', 'f', 't', '1'],
    [FREE, 'f', 't', 't', '1'],
  ].sort((a, b) => a[0].localeCompare(b[0])));
  assert.throws(() => sql(`select * from public.list_push_users();`, { user: FREE }), /permission denied/);
});

test('deleting the account deletes its devices', { skip }, () => {
  sql(`delete from auth.users where id = '${FREE}';`);
  assert.deepEqual(sql(`select count(*) from public.push_subscriptions where user_id = '${FREE}';`), [['0']]);
});
