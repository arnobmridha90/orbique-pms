-- Finance records (supabase/migrations/0037_finance_items.sql): only members with "See business health reports"
-- (reports.finance, finance_can) read or change them; owners always, every other role only when granted; never another
-- workspace, never anon; reset_org clears them. Runs in one transaction and rolls back. A failed check raises an error.
\o /dev/null
begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000e001', 'fin-owner@t'), ('00000000-0000-4000-8000-00000000e002', 'fin-acc@t'),
  ('00000000-0000-4000-8000-00000000e003', 'fin-acc2@t'), ('00000000-0000-4000-8000-00000000e004', 'fin-house@t'),
  ('00000000-0000-4000-8000-00000000e005', 'fin-owner-b@t'), ('00000000-0000-4000-8000-00000000e006', 'fin-susp@t');
insert into public.orgs (id, name) values ('00000000-0000-4000-8000-00000000f001', 'Finance A'), ('00000000-0000-4000-8000-00000000f002', 'Finance B');
insert into public.members (org_id, user_id, staff_id, role) values
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000e001', 'u1', 'owner'),
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000e002', 's2', 'accountant'),
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000e003', 's3', 'accountant'),
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000e004', 's4', 'housekeeping'),
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000e006', 's6', 'accountant'),
  ('00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000e005', 'u1', 'owner');
-- s3 (accountant, Reports at View by default) is granted the action; s4 (housekeeping) has it but no Reports section;
-- s6 has it but is suspended
insert into public.blobs (org_id, key, data) values
  ('00000000-0000-4000-8000-00000000f001', 'staffMeta', '{"v":{"s3":{"overrides":{"reports.finance":true}},"s4":{"overrides":{"reports.finance":true}},"s6":{"status":"suspended","overrides":{"reports.finance":true}}}}');
insert into public.finance_items (org_id, id, data) values
  ('00000000-0000-4000-8000-00000000f001', 'FI-1', '{"kind":"deposit","amount":100}'),
  ('00000000-0000-4000-8000-00000000f002', 'FI-1', '{"kind":"deposit","amount":999}');
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u)::text end, true); $$;
create or replace function pg_temp.check(who text, want boolean) returns void language plpgsql as $$
declare a constant uuid := '00000000-0000-4000-8000-00000000f001'; b constant uuid := '00000000-0000-4000-8000-00000000f002'; n int; ok boolean;
begin
  perform pg_temp.as_user(who);
  select count(*) into n from public.finance_items where org_id = a;
  if (n = 1) <> want then raise exception '% reading: % rows', who, n; end if;
  update public.finance_items set data = data || '{"note":"x"}' where org_id = a and id = 'FI-1';
  if found <> want then raise exception '% updating: %', who, found; end if;
  begin insert into public.finance_items (org_id, id, data) values (a, 'FI-2', '{}'); ok := true;
  exception when insufficient_privilege then ok := false; end;
  if ok <> want then raise exception '% inserting: %', who, ok; end if;
  delete from public.finance_items where org_id = a and id = 'FI-2';
  if found <> want then raise exception '% deleting: %', who, found; end if;
  select count(*) into n from public.finance_items where org_id = b;
  if n <> 0 then raise exception '% reads workspace B', who; end if;
  update public.finance_items set data = '{}' where org_id = b;
  if found then raise exception '% changed workspace B', who; end if;
  begin insert into public.finance_items (org_id, id, data) values (b, 'FI-9', '{}'); ok := true;
  exception when insufficient_privilege then ok := false; end;
  if ok then raise exception '% wrote into workspace B', who; end if;
  raise notice 'ok: % %', who, case when want then 'reads and changes them' else 'reaches nothing' end;
end $$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;
select pg_temp.check('00000000-0000-4000-8000-00000000e001', true);
select pg_temp.check('00000000-0000-4000-8000-00000000e002', false);
select pg_temp.check('00000000-0000-4000-8000-00000000e003', true);
select pg_temp.check('00000000-0000-4000-8000-00000000e004', false);
select pg_temp.check('00000000-0000-4000-8000-00000000e006', false);
select pg_temp.check(null, false);
reset role;
set local role anon;
do $$ begin
  begin perform count(*) from public.finance_items; raise exception 'anon reads finance_items';
  exception when insufficient_privilege then raise notice 'ok: anon is refused'; end;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-4000-8000-00000000e001');
select public.reset_org('00000000-0000-4000-8000-00000000f001');
do $$ declare n int; begin
  select count(*) into n from public.finance_items where org_id = '00000000-0000-4000-8000-00000000f001'; if n <> 0 then raise exception 'reset_org left % rows', n; end if;
  select count(*) into n from public.finance_items where org_id = '00000000-0000-4000-8000-00000000f002'; if n <> 1 then raise exception 'reset_org touched another workspace'; end if;
  raise notice 'ok: reset_org clears this workspace only';
end $$;
rollback;
