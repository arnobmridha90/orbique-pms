-- 0037: finance records for the business health reports (Reports; app/pages/finitems.js, docs/notes/business-health.md):
-- deposits paid, other money owed to the business, money it owes, loans, guest deposits held, the owner's money in and
-- out, bank balances, and one 'settings' row (targets, payout timing, how far each booking site has paid out).
--
--   * finance_can(org): may the signed-in member see and change them. The same rule as the app's O.can('reports.finance')
--     and built like unit_file_can() (0023): owners always; anyone else needs the Reports section and the action switched
--     on for them or their role. No role has it by default.
--   * finance_items: one row per record (org_id, id), data = the record as the app holds it. Never in records / blobs,
--     which every member reads. Changes only in an active workspace (can_write). anon has no access.
--   * reset_org() as in 0023, and it also clears these rows.
--
-- Re-runnable.

create or replace function public.finance_can(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  m record; meta jsonb; ov jsonb; perms jsonb; saved jsonb; lvl text; act constant text := 'reports.finance';
  -- the app's O.DEFAULT_ROLE_PERMS for the Reports section; no role has reports.finance by default
  defaults constant jsonb := '{"ops": {"sections": {"reports": "view"}}, "accountant": {"sections": {"reports": "view"}},
                               "housekeeping": {"sections": {}}, "frontdesk": {"sections": {}}, "maintenance": {"sections": {}}}';
begin
  if p_org is null or auth.uid() is null then return false; end if;
  select mm.role, mm.staff_id into m from members mm where mm.org_id = p_org and mm.user_id = auth.uid() and mm.status = 'active';
  if not found then return false; end if;
  select case when jsonb_typeof(b.data->'v') = 'object' then b.data->'v' end into meta from blobs b where b.org_id = p_org and b.key = 'staffMeta';
  meta := case when jsonb_typeof(meta->m.staff_id) = 'object' then meta->m.staff_id else '{}'::jsonb end;
  if meta->>'status' = 'suspended' then return false; end if;
  if m.role = 'owner' then return true; end if;
  ov := case when jsonb_typeof(meta->'overrides') = 'object' then meta->'overrides' else '{}'::jsonb end;
  select case when jsonb_typeof(b.data->'v') = 'object' then b.data->'v' end into perms from blobs b where b.org_id = p_org and b.key = 'rolePerms';
  if perms is null then perms := defaults; end if;
  saved := case when jsonb_typeof(perms->m.role) = 'object' then perms->m.role else null end;
  -- the section level: View is enough (a 'see' action)
  if ov ? 'section:reports' then
    lvl := coalesce(nullif(ov->>'section:reports', ''), 'none');
  elsif saved is not null and jsonb_typeof(saved->'sections') = 'object' and not (saved->'sections' ? 'reports') then
    lvl := coalesce(defaults->m.role->'sections'->>'reports', 'none');
  else
    lvl := coalesce(saved->'sections'->>'reports', 'none');
  end if;
  if lvl not in ('view', 'edit') then return false; end if;
  -- the action: the person's own override, then the saved role (a role saved before this action existed: off)
  if ov ? act then return jsonb_typeof(ov->act) = 'boolean' and (ov->act)::text = 'true'; end if;
  return coalesce(jsonb_typeof(saved->'actions'->act) = 'boolean' and (saved->'actions'->act)::text = 'true', false);
end $$;

do $$
begin
  revoke all on function public.finance_can(uuid) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.finance_can(uuid) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.finance_can(uuid) to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.finance_can(uuid) to service_role; end if;
end $$;

create table if not exists public.finance_items (
  org_id uuid not null references public.orgs on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,80}$'),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 65536),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (org_id, id)
);
alter table public.finance_items enable row level security;
drop trigger if exists finance_items_stamp on public.finance_items;
create trigger finance_items_stamp before insert or update on public.finance_items for each row execute function public.stamp_change();

drop policy if exists finance_items_read on public.finance_items;
create policy finance_items_read on public.finance_items for select to authenticated
  using (public.finance_can(org_id));
drop policy if exists finance_items_insert on public.finance_items;
create policy finance_items_insert on public.finance_items for insert to authenticated
  with check (public.can_write(org_id) and public.finance_can(org_id));
drop policy if exists finance_items_update on public.finance_items;
create policy finance_items_update on public.finance_items for update to authenticated
  using (public.can_write(org_id) and public.finance_can(org_id))
  with check (public.can_write(org_id) and public.finance_can(org_id));
drop policy if exists finance_items_delete on public.finance_items;
create policy finance_items_delete on public.finance_items for delete to authenticated
  using (public.can_write(org_id) and public.finance_can(org_id));

revoke all on public.finance_items from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on public.finance_items from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on public.finance_items from authenticated';
    execute 'grant select, insert, update, delete on public.finance_items to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant select, insert, update, delete on public.finance_items to service_role'; end if;
end $$;

-- as in 0023, and the workspace's finance records go too
create or replace function public.reset_org(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.member_role(p_org) <> 'owner' or public.member_role(p_org) is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.channex_properties p where p.org_id = p_org and public.channex__connected(p.status)) then
    raise exception 'Disconnect channels in Channels first' using errcode = '55000';
  end if;
  delete from public.records r where r.org_id = p_org and not (r.coll = 'staff' and exists (select 1 from public.members m where m.org_id = p_org and m.staff_id = r.id));
  delete from public.blobs b where b.org_id = p_org and b.key not in ('workspaceBrand');
  delete from public.unit_files u where u.org_id = p_org;
  delete from public.finance_items f where f.org_id = p_org;
end $$;
