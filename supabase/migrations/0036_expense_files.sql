-- 0036: receipts on expenses as files (Expenses; app/pages/expenses.js, app/pages/expense-files.js): photos and PDFs.
--
-- What is here:
--   * the private Storage bucket expense-files, at <org id>/<expense id>/<file>, 20 MB, PDF / JPEG / PNG / WebP / HEIC.
--     The expense record keeps only the list ({id, path, name, mime, size}); files open with short-lived signed addresses.
--   * expense_files_can(name, uploader, action): may the signed-in member 'read', 'add' or 'remove' this file. Always an
--     active member of the workspace named by the first part of the path, not suspended in staffMeta; changes also need an
--     active workspace (can_write). Account owners: everything. Anyone else, by the app's O.can (app/core.js):
--       read    needs the Expenses section, and "See everyone's expenses", or it is their own expense (they paid or
--               recorded it), or they uploaded the file
--       add     to their own expense; or, before the expense is saved, with "Record their own expenses"
--       remove  only what they uploaded (an upload whose expense could not be saved)
--     anon has no access at all.
--
-- Built like 0023 (unit-docs). Re-runnable: functions are replaced, policies dropped and created again, the bucket upserted.

create or replace function public.expense_files_can(p_name text, p_uploader uuid, p_action text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  seg text[] := string_to_array(coalesce(p_name, ''), '/'); o uuid;
  m record; meta jsonb; ov jsonb; perms jsonb; saved jsonb; lvl text; act text; allowed boolean; e jsonb; own boolean;
  -- the app's O.DEFAULT_ROLE_PERMS for the Expenses section
  defaults constant jsonb := '{"ops": {"sections": {"expenses": "edit"}, "actions": {"expenses.record": true, "expenses.viewAll": true}},
    "housekeeping": {"sections": {"expenses": "edit"}, "actions": {"expenses.record": true, "expenses.viewAll": false}},
    "frontdesk": {"sections": {"expenses": "edit"}, "actions": {"expenses.record": true, "expenses.viewAll": false}},
    "maintenance": {"sections": {"expenses": "edit"}, "actions": {"expenses.record": true, "expenses.viewAll": false}},
    "accountant": {"sections": {"expenses": "edit"}, "actions": {"expenses.record": true, "expenses.viewAll": true}}}';
begin
  if auth.uid() is null or p_action is null or p_action not in ('read', 'add', 'remove') then return false; end if;
  if array_length(seg, 1) is distinct from 3 or seg[3] = '' or seg[2] !~ '^[A-Za-z0-9_-]{1,80}$' then return false; end if;
  if seg[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  o := seg[1]::uuid;
  select mm.role, mm.staff_id into m from members mm where mm.org_id = o and mm.user_id = auth.uid() and mm.status = 'active';
  if not found then return false; end if;
  select case when jsonb_typeof(b.data->'v') = 'object' then b.data->'v' end into meta from blobs b where b.org_id = o and b.key = 'staffMeta';
  meta := case when jsonb_typeof(meta->m.staff_id) = 'object' then meta->m.staff_id else '{}'::jsonb end;
  if meta->>'status' = 'suspended' then return false; end if;
  if p_action <> 'read' and not public.can_write(o) then return false; end if;
  if m.role = 'owner' then return true; end if;
  if p_action = 'remove' then return coalesce(p_uploader = auth.uid(), false); end if;

  ov := case when jsonb_typeof(meta->'overrides') = 'object' then meta->'overrides' else '{}'::jsonb end;
  select case when jsonb_typeof(b.data->'v') = 'object' then b.data->'v' end into perms from blobs b where b.org_id = o and b.key = 'rolePerms';
  if perms is null then perms := defaults; end if;
  saved := case when jsonb_typeof(perms->m.role) = 'object' then perms->m.role else null end;
  if ov ? 'section:expenses' then
    lvl := coalesce(nullif(ov->>'section:expenses', ''), 'none');
  elsif saved is not null and jsonb_typeof(saved->'sections') = 'object' and not (saved->'sections' ? 'expenses') then
    lvl := coalesce(defaults->m.role->'sections'->>'expenses', 'none');
  else
    lvl := coalesce(saved->'sections'->>'expenses', 'none');
  end if;
  if lvl not in ('view', 'edit') then return false; end if;

  -- their own expense: they paid it or recorded it
  select r.data into e from records r where r.org_id = o and r.coll = 'expenses' and r.id = seg[2];
  own := found and (coalesce(e->>'paidBy' = m.staff_id, false) or coalesce(e->>'recordedBy' = m.staff_id, false));
  if own then return true; end if;
  if p_action = 'read' and p_uploader = auth.uid() then return true; end if;
  if p_action = 'add' and (e is not null or lvl <> 'edit') then return false; end if;

  act := case p_action when 'read' then 'expenses.viewAll' else 'expenses.record' end;
  if ov ? act then allowed := (ov->act) = 'true'::jsonb;
  elsif saved is not null and jsonb_typeof(saved->'actions') = 'object' and not (saved->'actions' ? act) then allowed := (defaults->m.role->'actions'->act) = 'true'::jsonb;
  else allowed := (saved->'actions'->act) = 'true'::jsonb;
  end if;
  return coalesce(allowed, false);
end $$;

do $$
declare f constant text := 'public.expense_files_can(text, uuid, text)';
begin
  execute 'revoke all on function ' || f || ' from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function ' || f || ' from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function ' || f || ' to authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function ' || f || ' to service_role'; end if;
end $$;

-- the private bucket and its policies (a plain Postgres without Supabase Storage skips this). Without the policies
-- nobody but the server reaches the files, so a database where they cannot be made fails closed. Files are never
-- changed in place, so there is no update policy.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('expense-files', 'expense-files', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  end if;
  if to_regclass('storage.objects') is not null then
    begin
      execute 'drop policy if exists expense_files_read on storage.objects';
      execute 'create policy expense_files_read on storage.objects for select to authenticated using (bucket_id = ''expense-files'' and public.expense_files_can(name, owner, ''read''))';
      execute 'drop policy if exists expense_files_insert on storage.objects';
      execute 'create policy expense_files_insert on storage.objects for insert to authenticated with check (bucket_id = ''expense-files'' and public.expense_files_can(name, owner, ''add''))';
      execute 'drop policy if exists expense_files_delete on storage.objects';
      execute 'create policy expense_files_delete on storage.objects for delete to authenticated using (bucket_id = ''expense-files'' and public.expense_files_can(name, owner, ''remove''))';
    exception when insufficient_privilege then
      raise warning 'expense-files: the Storage policies could not be created (%), so members cannot reach the files yet', sqlerrm;
    end;
  end if;
end $$;
