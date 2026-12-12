-- Empty-room price cut (supabase/migrations/0034_rate_cut_guard.sql): an app save that had not seen a cut does not put
-- the old rates or unit prices back; changes made on purpose after the cut (a price by hand, a later cut, Undo) go
-- through; server writes are stored as sent. Runs in one transaction and rolls back. Any failed check raises an error.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/sql/rate_cut.sql
\o /dev/null
begin;
insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000c001', 'owner@t');
insert into public.orgs (id, name) values ('00000000-0000-4000-8000-00000000c101', 'Rate cut test');
insert into public.members (org_id, user_id, staff_id, role) values ('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-00000000c001', 'u1', 'owner');

create or replace function pg_temp.d(n int) returns text language sql as $$ select to_char((now() at time zone 'Asia/Kuala_Lumpur')::date + n, 'YYYY-MM-DD'); $$;
create or replace function pg_temp.save_rates(days jsonb) returns void language sql as $$
  insert into public.records (org_id, coll, id, data) values ('00000000-0000-4000-8000-00000000c101', 'channelRates', 'CR-RP1-m',
    jsonb_build_object('id', 'CR-RP1-m', 'planId', 'RP1', 'unitTypeId', 'UT1', 'month', 'm', 'days', days))
    on conflict (org_id, coll, id) do update set data = excluded.data;
$$;
create or replace function pg_temp.day(k text) returns jsonb language sql as $$
  select data->'days'->k from public.records where org_id = '00000000-0000-4000-8000-00000000c101' and coll = 'channelRates' and id = 'CR-RP1-m';
$$;
create or replace function pg_temp.save_blob(k text, v jsonb) returns void language sql as $$
  insert into public.blobs (org_id, key, data) values ('00000000-0000-4000-8000-00000000c101', k, jsonb_build_object('v', v))
    on conflict (org_id, key) do update set data = excluded.data;
$$;
create or replace function pg_temp.price(u text, k text) returns jsonb language sql as $$
  select data->'v'->u->k from public.blobs where org_id = '00000000-0000-4000-8000-00000000c101' and key = 'priceOverrides';
$$;

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000c001')::text, true);
set local role authenticated;

-- before the cut: 255 on tomorrow and the day after, a stop-sell on day 3
select pg_temp.save_rates(jsonb_build_object(pg_temp.d(1), '{"rate":255,"src":"model"}'::jsonb, pg_temp.d(2), '{"rate":255,"src":"model"}'::jsonb, pg_temp.d(3), '{"stopSell":true}'::jsonb));
-- the cut: days 1 and 2 at 229.5, stamped
select pg_temp.save_rates(jsonb_build_object(
  pg_temp.d(1), '{"rate":229.5,"src":"manual","rc":{"id":"RC1","at":"2026-12-12T10:00:00.000Z"},"sent":{"at":"2026-12-12T10:00:00.000Z","f":["rate"]}}'::jsonb,
  pg_temp.d(2), '{"rate":229.5,"src":"manual","rc":{"id":"RC1","at":"2026-12-12T10:00:00.000Z"},"sent":{"at":"2026-12-12T10:00:00.000Z","f":["rate"]}}'::jsonb,
  pg_temp.d(3), '{"stopSell":true}'::jsonb));

-- a stale app saves its older copy (and opens day 3 on purpose, a day the cut did not touch)
select pg_temp.save_rates(jsonb_build_object(pg_temp.d(1), '{"rate":255,"src":"model"}'::jsonb, pg_temp.d(3), '{"minStay":2,"sent":{"at":"2026-12-12T09:00:00.000Z","f":["min_stay_arrival"]}}'::jsonb));
do $$ begin
  if (pg_temp.day(pg_temp.d(1))->>'rate')::numeric <> 229.5 then raise exception 'stale copy replaced the cut day: %', pg_temp.day(pg_temp.d(1)); end if;
  if (pg_temp.day(pg_temp.d(2))->>'rate')::numeric <> 229.5 then raise exception 'stale copy dropped the cut day: %', pg_temp.day(pg_temp.d(2)); end if;
  if pg_temp.day(pg_temp.d(3)) <> '{"minStay":2,"sent":{"at":"2026-12-12T09:00:00.000Z","f":["min_stay_arrival"]}}'::jsonb then raise exception 'an untouched day was not saved: %', pg_temp.day(pg_temp.d(3)); end if;
  raise notice 'ok: a stale copy keeps the cut days, other days are saved';
end $$;

-- a price set by hand after the cut goes through (sent.at newer), the cut stamp may stay
select pg_temp.save_rates(jsonb_build_object(
  pg_temp.d(1), '{"rate":240,"src":"manual","rc":{"id":"RC1","at":"2026-12-12T10:00:00.000Z"},"sent":{"at":"2026-12-12T11:00:00.000Z","f":["rate"]}}'::jsonb,
  pg_temp.d(2), '{"rate":229.5,"src":"manual","rc":{"id":"RC1","at":"2026-12-12T10:00:00.000Z"},"sent":{"at":"2026-12-12T10:00:00.000Z","f":["rate"]}}'::jsonb));
do $$ begin
  if (pg_temp.day(pg_temp.d(1))->>'rate')::numeric <> 240 then raise exception 'a price by hand was refused: %', pg_temp.day(pg_temp.d(1)); end if;
  raise notice 'ok: a price set by hand after the cut is saved';
end $$;

-- Undo (a newer rc) goes through, even with no rate left
select pg_temp.save_rates(jsonb_build_object(
  pg_temp.d(1), '{"rate":240,"src":"manual","rc":{"id":"RC1","at":"2026-12-12T10:00:00.000Z"},"sent":{"at":"2026-12-12T11:00:00.000Z","f":["rate"]}}'::jsonb,
  pg_temp.d(2), '{"rc":{"id":"RC1","at":"2026-12-12T12:00:00.000Z","undo":true},"sent":{"at":"2026-12-12T12:00:00.000Z","f":["rate"]}}'::jsonb));
do $$ begin
  if pg_temp.day(pg_temp.d(2)) ? 'rate' then raise exception 'undo was refused: %', pg_temp.day(pg_temp.d(2)); end if;
  raise notice 'ok: Undo is saved';
end $$;

-- unit prices: the cut log and the cut prices
select pg_temp.save_blob('priceOverrides', jsonb_build_object('P1', jsonb_build_object(pg_temp.d(1), 255), 'P2', jsonb_build_object(pg_temp.d(1), 300)));
select pg_temp.save_blob('rateCuts', jsonb_build_array(jsonb_build_object('id', 'RC1', 'to', pg_temp.d(2), 'undoneAt', null,
  'units', jsonb_build_array(jsonb_build_array('P1', pg_temp.d(1), 255, 229.5), jsonb_build_array('P1', pg_temp.d(2), null, 229.5)))));
select pg_temp.save_blob('priceOverrides', jsonb_build_object('P1', jsonb_build_object(pg_temp.d(1), 229.5, pg_temp.d(2), 229.5), 'P2', jsonb_build_object(pg_temp.d(1), 300)));
-- a stale app puts back 255 and has no price on day 2; it also changes P2 on purpose
select pg_temp.save_blob('priceOverrides', jsonb_build_object('P1', jsonb_build_object(pg_temp.d(1), 255), 'P2', jsonb_build_object(pg_temp.d(1), 310)));
do $$ begin
  if (pg_temp.price('P1', pg_temp.d(1)) #>> '{}')::numeric <> 229.5 then raise exception 'stale unit price came back: %', pg_temp.price('P1', pg_temp.d(1)); end if;
  if (pg_temp.price('P1', pg_temp.d(2)) #>> '{}')::numeric <> 229.5 then raise exception 'cut unit price dropped: %', pg_temp.price('P1', pg_temp.d(2)); end if;
  if (pg_temp.price('P2', pg_temp.d(1)) #>> '{}')::numeric <> 310 then raise exception 'other unit price not saved'; end if;
  raise notice 'ok: a stale copy keeps the cut unit prices, others are saved';
end $$;
-- a different price on purpose goes through
select pg_temp.save_blob('priceOverrides', jsonb_build_object('P1', jsonb_build_object(pg_temp.d(1), 220, pg_temp.d(2), 229.5)));
do $$ begin
  if (pg_temp.price('P1', pg_temp.d(1)) #>> '{}')::numeric <> 220 then raise exception 'a new price was refused'; end if;
  raise notice 'ok: a different unit price is saved';
end $$;
-- once the cut is marked undone, the old prices may come back
select pg_temp.save_blob('rateCuts', jsonb_build_array(jsonb_build_object('id', 'RC1', 'to', pg_temp.d(2), 'undoneAt', '2026-12-12T13:00',
  'units', jsonb_build_array(jsonb_build_array('P1', pg_temp.d(1), 255, 229.5), jsonb_build_array('P1', pg_temp.d(2), null, 229.5)))));
select pg_temp.save_blob('priceOverrides', jsonb_build_object('P1', jsonb_build_object(pg_temp.d(1), 220)));
do $$ begin
  if pg_temp.price('P1', pg_temp.d(2)) is not null then raise exception 'undo of a unit price refused'; end if;
  raise notice 'ok: after Undo the old unit prices are saved';
end $$;

-- a server write (no signed-in user) is stored as sent
reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.save_rates(jsonb_build_object(
  pg_temp.d(1), '{"rate":200,"rc":{"id":"RC9","at":"2026-12-12T15:00:00.000Z"}}'::jsonb));
select pg_temp.save_rates('{}'::jsonb);
do $$ begin
  if pg_temp.day(pg_temp.d(1)) is not null then raise exception 'a server write was changed'; end if;
  raise notice 'ok: a server write is stored as sent';
end $$;
rollback;
