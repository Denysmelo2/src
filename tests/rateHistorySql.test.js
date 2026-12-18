// Migrations 0064 (store_rate_history), 0065 (rate_changes) and 0067 (rate_snapshots) on a
// real Postgres, with a few made-up stores (handovers 18/12/2026, "Testes", and 18/12/2026 (b)).
//
// Runs only when PG_TEST_URL points at a Postgres server where this user
// may create databases, e.g.
//   PG_TEST_URL=postgres://postgres@localhost:5432/postgres npm test
// It makes its own throwaway database, so nothing else on the server is
// touched, and drops it at the end. Without PG_TEST_URL it is skipped.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const BASE = process.env.PG_TEST_URL;
const read = (f) => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8');
const MIGRATIONS = [read('0064_store_rate_history.sql'), read('0065_rate_changes.sql'), read('0067_rate_snapshots.sql')];
const DB = `sg_rate_history_test_${process.pid}`;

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

const A = '00000000-0000-0000-0000-00000000000a'; // Boots-like: events and offers
const B = '00000000-0000-0000-0000-00000000000b'; // offers, no events
const C = '00000000-0000-0000-0000-00000000000c'; // an old inactive offer only

// A London day `n` days ago at `hh:mm`, as a timestamptz expression.
const at = (n, hhmm = '12:00') =>
  `((((now() at time zone 'Europe/London')::date - ${n}) + time '${hhmm}') at time zone 'Europe/London')`;
const dayAgo = (n) => `((now() at time zone 'Europe/London')::date - ${n})`;

const SCHEMA = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create table public.stores (id uuid primary key, name text);
create table public.cashback_offers (id serial primary key, store_id uuid, platform text, rate numeric,
  is_active boolean, last_verified_at timestamptz);
create table public.gift_card_offers (id serial primary key, store_id uuid, platform text, discount_pct numeric,
  is_active boolean, last_verified_at timestamptz);
create table public.point_offers (id serial primary key, store_id uuid, airline text, earn_rate numeric,
  is_active boolean, last_verified_at timestamptz);
create table public.booster_events (id serial primary key, store_id uuid, platform text, offer_table text,
  event text, old_rate numeric, new_rate numeric, detected_at timestamptz);
grant usage on schema public to anon, authenticated, service_role;
grant select on all tables in schema public to anon, authenticated, service_role;
`;

// Loaded with triggers off (session_replication_role = replica), like
// offers that were already there when 0065 is applied.
const FIXTURES = `
set session_replication_role = replica;
insert into public.stores values ('${A}', 'Boots-like'), ('${B}', 'Flat'), ('${C}', 'Old');

insert into public.cashback_offers (store_id, platform, rate, is_active, last_verified_at) values
  ('${A}', 'quidco', 6, true, now()),
  ('${A}', 'topcashback', 9, true, now()),
  ('${B}', 'quidco', 5, true, now()),
  ('${C}', 'quidco', 4, false, now() - interval '200 days');
insert into public.gift_card_offers (store_id, platform, discount_pct, is_active, last_verified_at) values
  ('${A}', 'jamdoughnut', 4, true, now()),
  ('${A}', 'everup', 7, true, ${at(7)});
insert into public.point_offers (store_id, airline, earn_rate, is_active, last_verified_at) values
  ('${A}', 'British Airways Avios', 8, true, now());

-- Inserted out of order on purpose.
insert into public.booster_events (store_id, platform, offer_table, event, old_rate, new_rate, detected_at) values
  ('${A}', 'quidco', 'cashback', 'left_boost',    10,  1.5, ${at(100)}),
  ('${A}', 'quidco', 'cashback', 'left_boost',     8,  3,   ${at(50, '18:00')}),
  ('${A}', 'quidco', 'cashback', 'entered_boost', 1.5, 10,  ${at(120)}),
  ('${A}', 'quidco', 'cashback', 'entered_boost', 1.5, 8,   ${at(50, '09:00')}),
  ('${A}', 'jamdoughnut', 'gift_card', 'entered_boost', 3, 4.5, ${at(30)}),
  ('${A}', 'topcashback', 'cashback', 'entered_boost', 2, 9, ${at(20)}),
  ('${A}', 'British Airways Avios', 'points', 'entered_boost', 6, 8, ${at(10)});
set session_replication_role = origin;
`;

const enabled = Boolean(BASE);

before(() => {
  if (!enabled) return;
  sql(`drop database if exists ${DB}; create database ${DB};`, { url: BASE });
  sql(SCHEMA);
  for (const m of MIGRATIONS) {
    sql(m);
    sql(m); // a second run changes nothing
  }
  sql(FIXTURES);
});

after(() => {
  if (enabled) sql(`drop database if exists ${DB};`, { url: BASE });
});

/** { 'offer_table|platform': [{ day, unit, rate, boosts }] } for one store. */
function history(store, days = 90, role = 'authenticated') {
  const rows = sql(`select day, offer_table, platform, unit, rate, boosts from public.store_rate_history('${store}', ${days});`, { role });
  const out = {};
  for (const [day, ot, platform, unit, rate, boosts] of rows) {
    (out[`${ot}|${platform}`] ||= []).push({ day, unit, rate: Number(rate), boosts: Number(boosts) });
  }
  return out;
}

const dayStr = (n) => sql(`select ${dayAgo(n)};`)[0][0];

test('a store with events: 90 rows per source, retired TopCashback left out', { skip: !enabled && 'PG_TEST_URL not set' }, () => {
  const h = history(A);
  assert.equal(h['cashback|quidco'].length, 90);
  assert.equal(h['gift_card|jamdoughnut'].length, 90);
  assert.equal(h['points|British Airways Avios'].length, 90);
  assert.equal(h['cashback|topcashback'], undefined);
  assert.equal(h['points|British Airways Avios'][0].unit, 'points');
  assert.equal(h['cashback|quidco'][0].unit, 'pct');
  assert.equal(h['cashback|quidco'][89].day, dayStr(0));
});

test('two events on one day: the last one wins; today is the offer rate', { skip: !enabled && 'PG_TEST_URL not set' }, () => {
  const q = new Map(history(A)['cashback|quidco'].map((p) => [p.day, p]));
  assert.equal(q.get(dayStr(51)).rate, 1.5);
  assert.equal(q.get(dayStr(50)).rate, 3);
  assert.equal(q.get(dayStr(49)).rate, 3);
  assert.equal(q.get(dayStr(0)).rate, 6); // the offer today, not the last event
  assert.equal(q.get(dayStr(50)).boosts, 1);
});

test('before the first event: the first event\'s old rate (events out of order)', { skip: !enabled && 'PG_TEST_URL not set' }, () => {
  const q = new Map(history(A, 200)['cashback|quidco'].map((p) => [p.day, p]));
  assert.equal(q.get(dayStr(130)).rate, 1.5);
  assert.equal(q.get(dayStr(120)).rate, 10);
  assert.equal(q.get(dayStr(120)).boosts, 1);
  assert.equal(q.get(dayStr(110)).rate, 10);
  assert.equal(q.get(dayStr(100)).rate, 1.5);
});

test('a source read a week ago (EverUp) stops at its last read', { skip: !enabled && 'PG_TEST_URL not set' }, () => {
  const e = history(A)['gift_card|everup'];
  assert.equal(e.length, 83);
  assert.equal(e[e.length - 1].day, dayStr(7));
  assert.ok(e.every((p) => p.rate === 7));
});

test('a store with no events repeats today\'s rate; an old inactive offer gives nothing', { skip: !enabled && 'PG_TEST_URL not set' }, () => {
  const b = history(B)['cashback|quidco'];
  assert.equal(b.length, 90);
  assert.ok(b.every((p) => p.rate === 5 && p.boosts === 0));
  assert.deepEqual(history(C), {});
});

test('rate_changes: a rate set or changed is recorded; a re-read with the same rate is not', { skip: !enabled && 'PG_TEST_URL not set' }, () => {
  const D = '00000000-0000-0000-0000-00000000000d';
  sql(`insert into public.cashback_offers (store_id, platform, rate, is_active, last_verified_at) values ('${D}', 'quidco', 4, true, now());
       insert into public.gift_card_offers (store_id, platform, discount_pct, is_active, last_verified_at) values ('${D}', 'jamdoughnut', 3, true, now());
       insert into public.point_offers (store_id, airline, earn_rate, is_active, last_verified_at) values ('${D}', 'British Airways Avios', 5, true, now());
       update public.cashback_offers set last_verified_at = now() where store_id = '${D}';
       update public.cashback_offers set rate = 4 where store_id = '${D}';
       update public.cashback_offers set rate = 7.5 where store_id = '${D}';
       update public.gift_card_offers set discount_pct = 3.5 where store_id = '${D}';
       update public.point_offers set earn_rate = 6, last_verified_at = now() where store_id = '${D}';
       update public.point_offers set is_active = false where store_id = '${D}';`);
  const rows = sql(`select offer_table, platform, coalesce(old_rate::text, '-'), new_rate from public.rate_changes where store_id = '${D}' order by id;`);
  assert.deepEqual(rows, [
    ['cashback', 'quidco', '-', '4'],
    ['gift_card', 'jamdoughnut', '-', '3'],
    ['points', 'British Airways Avios', '-', '5'],
    ['cashback', 'quidco', '4', '7.5'],
    ['gift_card', 'jamdoughnut', '3', '3.5'],
    ['points', 'British Airways Avios', '5', '6'],
  ]);
  // A new offer has no line before the day it arrived.
  assert.equal(history(D)['cashback|quidco'].length, 1);
});

test('rate_changes feed the history, between and alongside boosts', { skip: !enabled && 'PG_TEST_URL not set' }, () => {
  // Store B was at 5%; it moved to 7% twenty days ago, outside any boost.
  sql(`insert into public.rate_changes (store_id, offer_table, platform, old_rate, new_rate, changed_at)
         values ('${B}', 'cashback', 'quidco', 5, 7, ${at(20)});
       set session_replication_role = replica;
       update public.cashback_offers set rate = 7 where store_id = '${B}';
       set session_replication_role = origin;`);
  const b = new Map(history(B)['cashback|quidco'].map((p) => [p.day, p]));
  assert.equal(b.get(dayStr(89)).rate, 5);
  assert.equal(b.get(dayStr(21)).rate, 5);
  assert.equal(b.get(dayStr(20)).rate, 7);
  assert.equal(b.get(dayStr(0)).rate, 7);
  assert.equal(b.get(dayStr(20)).boosts, 0);
  // Store A, Quidco: 10% after the boost of 120 days ago; a plain change
  // to 4% 110 days ago now shows, until the next boost event.
  sql(`insert into public.rate_changes (store_id, offer_table, platform, old_rate, new_rate, changed_at)
         values ('${A}', 'cashback', 'quidco', 10, 4, ${at(110)});`);
  const q = new Map(history(A, 200)['cashback|quidco'].map((p) => [p.day, p]));
  assert.equal(q.get(dayStr(111)).rate, 10);
  assert.equal(q.get(dayStr(110)).rate, 4);
  assert.equal(q.get(dayStr(101)).rate, 4);
  assert.equal(q.get(dayStr(100)).rate, 1.5);
});

test('anon may not call it', { skip: !enabled && 'PG_TEST_URL not set' }, () => {
  assert.throws(() => history(A, 90, 'anon'), /permission denied/);
  assert.throws(() => sql('select count(*) from public.rate_changes;', { role: 'anon' }), /permission denied/);
  assert.throws(() => sql(`insert into public.rate_changes (store_id, offer_table, platform, new_rate) values ('${A}', 'cashback', 'x', 1);`, { role: 'authenticated' }), /permission denied/);
  assert.ok(Object.keys(history(A, 90, 'service_role')).length > 0);
});

// 0067: the daily photo. These run last: once a photo exists, every day
// from the first photo on is read from the photos.
const skip = !enabled && 'PG_TEST_URL not set';
const snapsToday = () =>
  sql(`select store_id, offer_table, platform, rate from public.rate_snapshots
        where day = ${dayAgo(0)} order by store_id, offer_table, platform;`);

test('snapshot_rates(): active offers read today, retired out; a second run the same day adds nothing', { skip }, () => {
  const n1 = Number(sql('select public.snapshot_rates();', { role: 'service_role' })[0][0]);
  const first = snapsToday();
  assert.equal(first.length, n1);
  // Store A: Quidco, JamDoughnut and Avios points; EverUp (read a week
  // ago) and TopCashback (retired) are not in the photo.
  assert.deepEqual(first.filter(([st]) => st === A).map((r) => r.slice(1)), [
    ['cashback', 'quidco', '6'],
    ['gift_card', 'jamdoughnut', '4'],
    ['points', 'British Airways Avios', '8'],
  ]);
  // Run again, after a rate moved: same rows, the new rate.
  sql(`update public.cashback_offers set rate = 6.5 where store_id = '${A}' and platform = 'quidco';`);
  const n2 = Number(sql('select public.snapshot_rates();', { role: 'service_role' })[0][0]);
  const second = snapsToday();
  assert.equal(n2, n1);
  assert.equal(second.length, first.length);
  assert.deepEqual(second.find(([st, ot]) => st === A && ot === 'cashback'), [A, 'cashback', 'quidco', '6.5']);
  // Older than 400 days: deleted by the same run.
  sql(`insert into public.rate_snapshots (day, store_id, offer_table, platform, rate) values (${dayAgo(401)}, '${A}', 'cashback', 'quidco', 1);`);
  sql('select public.snapshot_rates();', { role: 'service_role' });
  assert.equal(sql(`select count(*) from public.rate_snapshots where day < ${dayAgo(400)};`)[0][0], '0');
});

test('only the service role takes the photo; signed-in users read it, anon does not', { skip }, () => {
  assert.throws(() => sql('select public.snapshot_rates();', { role: 'authenticated' }), /permission denied/);
  assert.throws(() => sql('select count(*) from public.rate_snapshots;', { role: 'anon' }), /permission denied/);
  assert.throws(() => sql(`insert into public.rate_snapshots (day, store_id, offer_table, platform, rate) values (${dayAgo(1)}, '${A}', 'cashback', 'x', 1);`, { role: 'authenticated' }), /permission denied/);
  assert.ok(Number(sql('select count(*) from public.rate_snapshots;', { role: 'authenticated' })[0][0]) > 0);
});

test('the history from the photos: a photo beats an event on its day; 3 days of carry, then the line stops', { skip }, () => {
  // Boots-like: Quidco at 6% all along; the boost ended 17 days ago and
  // its event said 1.5% (the bug of 18/12). Photos 10 and 5 days ago,
  // with a stray event on each of those days.
  const E = '00000000-0000-0000-0000-00000000000e';
  sql(`set session_replication_role = replica;
       insert into public.cashback_offers (store_id, platform, rate, is_active, last_verified_at) values ('${E}', 'quidco', 6, true, now());
       insert into public.booster_events (store_id, platform, offer_table, event, old_rate, new_rate, detected_at) values
         ('${E}', 'quidco', 'cashback', 'left_boost', 10, 1.5, ${at(17)}),
         ('${E}', 'quidco', 'cashback', 'left_boost', 8, 1.5, ${at(10, '09:00')}),
         ('${E}', 'quidco', 'cashback', 'entered_boost', 1.5, 9, ${at(5, '09:00')});
       set session_replication_role = origin;
       delete from public.rate_snapshots where day = ${dayAgo(0)} and store_id = '${E}';
       insert into public.rate_snapshots (day, store_id, offer_table, platform, rate) values
         (${dayAgo(10)}, '${E}', 'cashback', 'quidco', 6),
         (${dayAgo(5)}, '${E}', 'cashback', 'quidco', 6);`);
  const q = new Map(history(E, 30)['cashback|quidco'].map((p) => [p.day, p]));
  // Before the first photo (10 days ago, the earliest in the table): events.
  assert.equal(q.get(dayStr(11)).rate, 1.5);
  // The photo wins over the event of the same day.
  assert.equal(q.get(dayStr(10)).rate, 6);
  for (const d of [9, 8, 7]) assert.equal(q.get(dayStr(d)).rate, 6, `day ${d}`);
  assert.equal(q.has(dayStr(6)), false); // 4 days after the last photo: no line
  assert.equal(q.get(dayStr(5)).rate, 6);
  assert.equal(q.get(dayStr(5)).boosts, 1); // boosts still from booster_events
  for (const d of [4, 3, 2]) assert.equal(q.get(dayStr(d)).rate, 6, `day ${d}`);
  assert.equal(q.has(dayStr(1)), false);
  assert.equal(q.get(dayStr(0)).rate, 6); // today: the live offer
});
