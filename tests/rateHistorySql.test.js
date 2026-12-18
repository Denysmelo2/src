// Migration 0064 (store_rate_history) on a real Postgres, with a few
// made-up stores (handover 18/12/2026, "Testes").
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
const MIGRATION = readFileSync(new URL('../supabase/migrations/0064_store_rate_history.sql', import.meta.url), 'utf8');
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

const FIXTURES = `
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
`;

const enabled = Boolean(BASE);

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

test('anon may not call it', { skip: !enabled && 'PG_TEST_URL not set' }, () => {
  assert.throws(() => history(A, 90, 'anon'), /permission denied/);
  assert.ok(Object.keys(history(A, 90, 'service_role')).length > 0);
});
