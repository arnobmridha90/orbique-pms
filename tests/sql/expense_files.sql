-- Receipts on expenses (supabase/migrations/0036_expense_files.sql): who may read, add and remove files in the private
-- expense-files bucket. Needs the Storage stand-in (tests/sql/storage_stub.sql). One transaction, rolled back.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/sql/expense_files.sql
\o /dev/null
begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000e001', 'xowner@t'), ('00000000-0000-4000-8000-00000000e002', 'xops@t'),
  ('00000000-0000-4000-8000-00000000e003', 'xhouse@t'), ('00000000-0000-4000-8000-00000000e004', 'xhouse2@t'),
  ('00000000-0000-4000-8000-00000000e005', 'xowner-b@t');
insert into public.orgs (id, name) values ('00000000-0000-4000-8000-00000000f001', 'Expenses A'), ('00000000-0000-4000-8000-00000000f002', 'Expenses B');
insert into public.members (org_id, user_id, staff_id, role) values
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000e001', 'u1', 'owner'),
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000e002', 's2', 'ops'),
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000e003', 's3', 'housekeeping'),
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000e004', 's4', 'housekeeping'),
  ('00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000e005', 'u1', 'owner');
-- EX-1: s3's own expense; EX-2: the owner's. EX-1 exists in both workspaces, paid by 'u1' in B
insert into public.records (org_id, coll, id, data) values
  ('00000000-0000-4000-8000-00000000f001', 'expenses', 'EX-1', '{"id":"EX-1","paidBy":"s3","recordedBy":"s3"}'),
  ('00000000-0000-4000-8000-00000000f001', 'expenses', 'EX-2', '{"id":"EX-2","paidBy":"u1","recordedBy":"u1"}'),
  ('00000000-0000-4000-8000-00000000f002', 'expenses', 'EX-1', '{"id":"EX-1","paidBy":"u1","recordedBy":"u1"}');
insert into storage.objects (bucket_id, name, owner) values
  ('expense-files', '00000000-0000-4000-8000-00000000f001/EX-1/a.pdf', '00000000-0000-4000-8000-00000000e003'),
  ('expense-files', '00000000-0000-4000-8000-00000000f001/EX-2/a.pdf', '00000000-0000-4000-8000-00000000e001'),
  ('expense-files', '00000000-0000-4000-8000-00000000f002/EX-1/a.pdf', '00000000-0000-4000-8000-00000000e005');

create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u)::text end, true); $$;
-- the files the member sees, as 'A/EX-1 A/EX-2'
create or replace function pg_temp.sees(who text, want text) returns void language plpgsql as $$
declare got text;
begin
  perform pg_temp.as_user(who);
  select coalesce(string_agg(case split_part(name, '/', 1) when '00000000-0000-4000-8000-00000000f001' then 'A/' else 'B/' end || split_part(name, '/', 2), ' ' order by name), '') into got
    from storage.objects where bucket_id = 'expense-files';
  if got <> want then raise exception '% sees "%", not "%"', who, got, want; end if;
  raise notice 'ok: % sees "%"', right(who, 4), want;
end $$;
-- upload to a path (and take it back when it worked, as the app does after a failed save)
create or replace function pg_temp.adds(who text, path text, want boolean) returns void language plpgsql as $$
declare ok boolean; back text;
begin
  perform pg_temp.as_user(who);
  begin
    insert into storage.objects (bucket_id, name) values ('expense-files', path) returning name into back; ok := true;
  exception when insufficient_privilege then ok := false;
  end;
  if ok <> want then raise exception '% adding %: %', who, path, ok; end if;
  if ok then
    delete from storage.objects where bucket_id = 'expense-files' and name = path;
    if not found then raise exception '% cannot take back %', who, path; end if;
  end if;
  raise notice 'ok: % % add %', right(who, 4), case when want then 'can' else 'cannot' end, right(path, 12);
end $$;
create or replace function pg_temp.removes(who text, path text, want boolean) returns void language plpgsql as $$
begin
  perform pg_temp.as_user(who);
  delete from storage.objects where bucket_id = 'expense-files' and name = path;
  if found <> want then raise exception '% removing %: %', who, path, found; end if;
end $$;
\set A '00000000-0000-4000-8000-00000000f001'
\set B '00000000-0000-4000-8000-00000000f002'
\set owner '00000000-0000-4000-8000-00000000e001'
\set ops '00000000-0000-4000-8000-00000000e002'
\set house '00000000-0000-4000-8000-00000000e003'
\set house2 '00000000-0000-4000-8000-00000000e004'
\set ownerb '00000000-0000-4000-8000-00000000e005'

set local role authenticated;
select pg_temp.sees(:'owner', 'A/EX-1 A/EX-2');
select pg_temp.sees(:'ops', 'A/EX-1 A/EX-2');      -- See everyone's expenses
select pg_temp.sees(:'house', 'A/EX-1');           -- only their own
select pg_temp.sees(:'house2', '');
select pg_temp.sees(:'ownerb', 'B/EX-1');          -- the other workspace: only its own, though the expense id is the same
select pg_temp.adds(:'owner', :'A' || '/EX-1/new.pdf', true);
select pg_temp.adds(:'owner', :'B' || '/EX-1/evil.pdf', false);
select pg_temp.adds(:'ownerb', :'A' || '/EX-1/evil.pdf', false);
select pg_temp.adds(:'house', :'A' || '/EX-1/new.pdf', true);
select pg_temp.adds(:'house', :'A' || '/EX-NEW/new.pdf', true);   -- an expense about to be saved
select pg_temp.adds(:'house', :'A' || '/EX-2/new.pdf', false);    -- someone else's expense
select pg_temp.adds(:'ops', :'A' || '/EX-2/new.pdf', false);
select pg_temp.adds(:'owner', 'loose.pdf', false);
select pg_temp.adds(:'owner', :'A' || '/EX-1/sub/deep.pdf', false);
select pg_temp.removes(:'ops', :'A' || '/EX-2/a.pdf', false);     -- not theirs
select pg_temp.removes(:'ownerb', :'A' || '/EX-2/a.pdf', false);
select pg_temp.removes(:'house2', :'A' || '/EX-1/a.pdf', false);
select pg_temp.as_user(:'owner');
do $$ begin
  update storage.objects set metadata = '{"x":1}' where bucket_id = 'expense-files';
  if found then raise exception 'a file was changed in place'; end if;
end $$;
reset role;

-- Staff Access: ops without "See everyone's expenses"; s3 without the Expenses section; s4 cannot record
insert into public.blobs (org_id, key, data) values
  (:'A', 'rolePerms', '{"v":{"ops":{"sections":{"expenses":"edit"},"actions":{"expenses.record":true,"expenses.viewAll":false}},"housekeeping":{"sections":{"expenses":"edit"},"actions":{}}}}'),
  (:'A', 'staffMeta', '{"v":{"s3":{"overrides":{"section:expenses":"none"}},"s4":{"overrides":{"expenses.record":false}}}}');
set local role authenticated;
select pg_temp.sees(:'ops', '');
select pg_temp.sees(:'house', '');
select pg_temp.adds(:'house', :'A' || '/EX-1/new.pdf', false);
select pg_temp.adds(:'house2', :'A' || '/EX-NEW/new.pdf', false);
reset role;
-- a role saved before the actions existed uses the app's defaults; a suspended member has nothing
update public.blobs set data = '{"v":{"s2":{"status":"suspended"}}}' where org_id = :'A' and key = 'staffMeta';
set local role authenticated;
select pg_temp.adds(:'house2', :'A' || '/EX-NEW/new.pdf', true);
select pg_temp.sees(:'ops', '');
select pg_temp.adds(:'ops', :'A' || '/EX-NEW/new.pdf', false);
reset role;
-- a paused workspace reads but does not change
update public.orgs set status = 'paused' where id = :'A';
set local role authenticated;
select pg_temp.sees(:'owner', 'A/EX-1 A/EX-2');
select pg_temp.adds(:'owner', :'A' || '/EX-1/new.pdf', false);
select pg_temp.removes(:'owner', :'A' || '/EX-1/a.pdf', false);
reset role;
update public.orgs set status = 'active' where id = :'A';
-- not signed in
set local role anon;
select pg_temp.as_user(null);
do $$ declare n int; begin
  select count(*) into n from storage.objects where bucket_id = 'expense-files';
  if n <> 0 then raise exception 'anon sees % files', n; end if;
end $$;
reset role;
do $$ begin
  if (select public from storage.buckets where id = 'expense-files') then raise exception 'the bucket is public'; end if;
  raise notice 'ok: the bucket is private, and anon sees nothing';
end $$;
rollback;
