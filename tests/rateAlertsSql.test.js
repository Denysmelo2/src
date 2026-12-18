// Migrations 0068 + 0069 (rate alerts) on a real Postgres, with made-up users and
// stores (handover 18/12/2026 (d), "Testes").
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
const MIGRATION = readFileSync(new URL('../supabase/migrations/0068_rate_alerts.sql', import.meta.url), 'utf8');
const MIGRATION_0069 = readFileSync(new URL('../supabase/migrations/0069_rate_alerts_everyone_nx.sql', import.meta.url), 'utf8');
const DB = `sg_rate_alerts_test_${process.pid}`;

const urlFor = (db) => {
  const u = new URL(BASE);
  u.pathname = `/${db}`;
  return u.toString();
};

/** Runs SQL with psql (as `user` when given, the way PostgREST does);
 *  returns the rows as arrays of strings. Throws with psql's message. */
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
    .filter((r) => !(user && r.length === 1 && r[0] === user)); // set_config's echo
}

const FREE = '00000000-0000-0000-0000-0000000000f1';
const PRO = '00000000-0000-0000-0000-0000000000a1';
const OTHER = '00000000-0000-0000-0000-0000000000f2';
const BOOTS = '00000000-0000-0000-0000-00000000000b';
const VPN = '00000000-0000-0000-0000-00000000000c';
const NX_NEW = '00000000-0000-0000-0000-00000000000d'; // in the NX network, no NX row yet
const NX_DROPPED = '00000000-0000-0000-0000-00000000000e'; // NX row turned off
const STORES = Array.from({ length: 22 }, (_, i) => `00000000-0000-0000-0001-${String(i).padStart(12, '0')}`);

const SCHEMA = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz default now(), raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
create table public.stores (id uuid primary key, name text, slug text, in_nx_network boolean default false);
create table public.user_profiles (user_id uuid, subscription_status text, trial_end timestamptz, role text);
create table public.user_notification_prefs (user_id uuid primary key, daily_email_enabled boolean default true);
create table public.cashback_offers (id serial primary key, store_id uuid, platform text, rate numeric,
  conditions text, rate_breakdown jsonb, is_active boolean, last_verified_at timestamptz);
create table public.gift_card_offers (id serial primary key, store_id uuid, platform text, discount_pct numeric,
  is_active boolean, last_verified_at timestamptz);
create table public.point_offers (id serial primary key, store_id uuid, airline text, earn_rate numeric,
  is_active boolean, last_verified_at timestamptz);
grant usage on schema public to anon, authenticated, service_role;
`;

const FIXTURES = `
insert into auth.users values ('${FREE}', 'free@example.test'), ('${PRO}', 'pro@example.test'), ('${OTHER}', 'other@example.test');
insert into public.user_profiles values ('${FREE}', null, null, 'user'), ('${PRO}', 'active', null, 'user'), ('${OTHER}', null, null, 'user');
insert into public.user_notification_prefs (user_id) values ('${FREE}');
alter table public.user_notification_prefs add column if not exists rate_alert_email_enabled boolean not null default true;
update public.user_notification_prefs set rate_alert_email_enabled = false where user_id = '${FREE}';
insert into public.stores values ('${BOOTS}', 'Boots', 'boots', true), ('${VPN}', 'Some VPN', 'some-vpn', false),
  ('${NX_NEW}', 'NX New', 'nx-new', true), ('${NX_DROPPED}', 'NX Dropped', 'nx-dropped', true);
insert into public.stores select s, 'Store ' || s, null, false from unnest(array['${STORES.join("','")}']::uuid[]) s;
insert into public.cashback_offers (store_id, platform, rate, conditions, rate_breakdown, is_active, last_verified_at) values
  ('${BOOTS}', 'quidco', 6, null, null, true, now()),
  ('${BOOTS}', 'topcashback', 15, null, null, true, now()),
  ('${BOOTS}', 'rakuten', 9, 'Up to', null, true, now() - interval '40 days'),
  ('${BOOTS}', 'nx rewards', 10, null, null, true, now()),
  ('${VPN}', 'quidco', 70, 'Up to', null, true, now()),
  ('${NX_NEW}', 'quidco', 4, null, null, true, now()),
  ('${NX_DROPPED}', 'NX Rewards', 10, null, null, false, now()),
  ('${NX_DROPPED}', 'quidco', 3, null, null, true, now());
insert into public.gift_card_offers (store_id, platform, discount_pct, is_active, last_verified_at) values
  ('${BOOTS}', 'jamdoughnut', 4, true, now()),
  ('${BOOTS}', 'everup', 12, true, now() - interval '31 days');
insert into public.point_offers (store_id, airline, earn_rate, is_active, last_verified_at) values
  ('${BOOTS}', 'British Airways Avios', 6, true, now()),
  ('${BOOTS}', 'British Airways Avios', 8, false, now());
`;

const enabled = Boolean(BASE);
const skip = !enabled && 'PG_TEST_URL not set';

before(() => {
  if (!enabled) return;
  sql(`drop database if exists ${DB}; create database ${DB};`, { url: BASE });
  sql(SCHEMA);
  sql(MIGRATION);
  sql(MIGRATION); // a second run changes nothing
  sql(MIGRATION_0069);
  sql(MIGRATION_0069);
  sql(FIXTURES);
});

after(() => {
  if (enabled) sql(`drop database if exists ${DB};`, { url: BASE });
});

const add = (user, store, threshold, kind = 'pct') =>
  sql(`insert into public.user_rate_alerts (user_id, store_id, kind, threshold) values ('${user}', '${store}', '${kind}', ${threshold}) returning id;`, { user })[0][0];

test('store_best_rates: the best fresh % (retired and stale out), up to, Avios', { skip }, () => {
  const rows = sql(`select store_id, best_pct, pct_platform, pct_offer_table, pct_up_to, best_avios
                      from public.store_best_rates(array['${BOOTS}', '${VPN}', '${STORES[0]}']::uuid[]) order by store_id;`);
  assert.deepEqual(rows, [
    [BOOTS, '10', 'nx rewards', 'cashback', 'f', '6'],
    [VPN, '70', 'quidco', 'cashback', 't', ''],
  ]);
});

test('store_best_rates: NX 10% for an NX-network store with no NX row yet, not for one NX dropped (0069)', { skip }, () => {
  const rows = sql(`select store_id, best_pct, pct_platform, pct_offer_table
                      from public.store_best_rates(array['${NX_NEW}', '${NX_DROPPED}', '${BOOTS}']::uuid[]) order by store_id;`);
  assert.deepEqual(rows, [
    [BOOTS, '10', 'nx rewards', 'cashback'], // the robot's row, not a second one
    [NX_NEW, '10', 'NX Rewards', 'cashback'],
    [NX_DROPPED, '3', 'quidco', 'cashback'],
  ]);
});

test('store_best_rates: service role only', { skip }, () => {
  assert.throws(() => sql(`select * from public.store_best_rates(array['${BOOTS}']::uuid[]);`, { user: FREE }), /permission denied/);
});

test('a free account has up to 20 alerts too (0069)', { skip }, () => {
  add(FREE, BOOTS, 8);
  add(FREE, VPN, 50);
  for (let i = 0; i < 18; i++) add(FREE, STORES[i], 5);
  assert.throws(() => add(FREE, STORES[18], 5), /You have 20 rate alerts, the most an account can have/);
  assert.deepEqual(sql(`select count(*) from public.user_rate_alerts where user_id = '${FREE}';`), [['20']]);
  // Back to Boots only, for the tests below.
  sql(`delete from public.user_rate_alerts where user_id = '${FREE}' and store_id <> '${BOOTS}';`, { user: FREE });
  assert.deepEqual(sql(`select count(*) from public.user_rate_alerts where user_id = '${FREE}';`), [['1']]);
  // Adding an alert turns its email back on after "Turn off all emails".
  assert.deepEqual(sql(`select rate_alert_email_enabled from public.user_notification_prefs where user_id = '${FREE}';`), [['t']]);
});

test('a subscriber has up to 20 alerts', { skip }, () => {
  for (let i = 0; i < 20; i++) add(PRO, STORES[i], 5);
  assert.throws(() => add(PRO, STORES[20], 5), /You have 20 rate alerts/);
  assert.deepEqual(sql(`select count(*) from public.user_rate_alerts where user_id = '${PRO}';`), [['20']]);
});

test('one alert per store and kind', { skip }, () => {
  sql(`delete from public.user_rate_alerts where user_id = '${PRO}' and store_id = '${STORES[19]}';`, { user: PRO });
  add(PRO, BOOTS, 6, 'avios');
  sql(`delete from public.user_rate_alerts where user_id = '${PRO}' and store_id = '${STORES[18]}';`, { user: PRO });
  assert.throws(() => add(PRO, BOOTS, 7, 'avios'), /duplicate key/);
});

test('RLS: nobody reads or changes another person\'s alert; anon sees nothing', { skip }, () => {
  assert.deepEqual(sql(`select count(*) from public.user_rate_alerts;`, { user: OTHER }), [['0']]);
  sql(`update public.user_rate_alerts set threshold = 1 where user_id = '${FREE}';`, { user: OTHER });
  sql(`delete from public.user_rate_alerts where user_id = '${FREE}';`, { user: OTHER });
  assert.deepEqual(sql(`select threshold from public.user_rate_alerts where user_id = '${FREE}';`), [['8']]);
  assert.throws(
    () => sql(`insert into public.user_rate_alerts (user_id, store_id, kind, threshold) values ('${FREE}', '${VPN}', 'pct', 5);`, { user: OTHER }),
    /your own account/
  );
  assert.throws(() => sql(`set role anon; select count(*) from public.user_rate_alerts;`), /permission denied/);
});

test('people change only the level and the switch; the firing state is the function\'s', { skip }, () => {
  assert.throws(() => sql(`update public.user_rate_alerts set is_above = true;`, { user: FREE }), /permission denied/);
  assert.throws(
    () => sql(`insert into public.user_rate_alerts (user_id, store_id, kind, threshold, is_above) values ('${OTHER}', '${VPN}', 'pct', 5, true);`, { user: OTHER }),
    /permission denied/
  );
});

test('a new level, or switching back on, re-arms the alert', { skip }, () => {
  sql(`update public.user_rate_alerts set is_above = true, last_triggered_rate = 10 where user_id = '${FREE}';`);
  sql(`update public.user_rate_alerts set is_active = false where user_id = '${FREE}';`, { user: FREE });
  assert.deepEqual(sql(`select is_above from public.user_rate_alerts where user_id = '${FREE}';`), [['t']]);
  sql(`update public.user_rate_alerts set is_active = true where user_id = '${FREE}';`, { user: FREE });
  assert.deepEqual(sql(`select is_above from public.user_rate_alerts where user_id = '${FREE}';`), [['f']]);
  sql(`update public.user_rate_alerts set is_above = true where user_id = '${FREE}';`);
  sql(`update public.user_rate_alerts set threshold = 9 where user_id = '${FREE}';`, { user: FREE });
  assert.deepEqual(sql(`select is_above, threshold from public.user_rate_alerts where user_id = '${FREE}';`), [['f', '9']]);
});

test('my_rate_alerts: only mine, with the store and today\'s rate', { skip }, () => {
  assert.deepEqual(sql(`select store_name, store_slug, kind, threshold, today_rate, today_up_to from public.my_rate_alerts();`, { user: FREE }), [
    ['Boots', 'boots', 'pct', '9', '10', 'f'],
  ]);
  const pro = sql(`select store_name, kind, today_rate from public.my_rate_alerts() where store_name = 'Boots';`, { user: PRO });
  assert.deepEqual(pro, [['Boots', 'avios', '6']]);
  assert.throws(() => sql(`set role anon; select * from public.my_rate_alerts();`), /permission denied/);
});

test('list_rate_alerts: active alerts with the owner\'s email and Pro rule; service role only', { skip }, () => {
  const rows = sql(`select email, can_see_pro, emails_on, store_name, kind, threshold from public.list_rate_alerts() where store_name = 'Boots' order by email;`);
  assert.deepEqual(rows, [
    ['free@example.test', 'f', 't', 'Boots', 'pct', '9'],
    ['pro@example.test', 't', 't', 'Boots', 'avios', '6'],
  ]);
  assert.throws(() => sql(`select * from public.list_rate_alerts();`, { user: FREE }), /permission denied/);
});

test('deleting the account deletes its alerts', { skip }, () => {
  sql(`delete from auth.users where id = '${OTHER}';`);
  sql(`delete from auth.users where id = '${FREE}';`);
  assert.deepEqual(sql(`select count(*) from public.user_rate_alerts where user_id = '${FREE}';`), [['0']]);
});
