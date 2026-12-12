-- 0034: an empty-room price cut (Calendar → Rates & restrictions → Cut empty-room prices, app/pages/ratecut.js) cannot
-- be undone by an app that had not seen it (Arnob, 2026-12-12; the 12 Nov 2026 cut was lost that way: an open app saved
-- its older copy of the rates over it, whole record wins).
--
-- What is here:
--   * records_ratecut_keep (channelRates): every day a cut writes carries rc {id, at} (which cut, and when, as an ISO
--     time). When an app save of a month of rates would replace such a day with a copy that is older than the cut (no
--     rc, or an older one, and no sent.at after the cut either), the cut day is kept. A later change on purpose always
--     goes through: a price set by hand stamps sent.at, a later cut or Undo stamps a newer rc, and an app that has the
--     cut keeps its rc when it changes the day. Only nights from two days ago on are looked at.
--   * blobs_ratecut_keep (priceOverrides): the unit prices a cut changed (blob rateCuts, the cut's log: units
--     [[unit, night, before, after]]) are kept when an app save would put back exactly the price from before the cut,
--     while the cut is not undone. Undo marks the cut undone (and saves) before it puts the old prices back.
-- Server writes (no signed-in user: the channel manager, SQL by hand) are stored as sent. Re-runnable.

create or replace function public.ratecut__keep_days() returns trigger
language plpgsql set search_path = '' as $$
declare days jsonb; k text; od jsonb; nd jsonb; cut text; since text;
begin
  if new.coll <> 'channelRates' or auth.uid() is null or new.deleted or old.deleted then return new; end if;
  if jsonb_typeof(old.data->'days') is distinct from 'object' then return new; end if;
  days := case when jsonb_typeof(new.data->'days') = 'object' then new.data->'days' else '{}'::jsonb end;
  since := to_char((now() at time zone 'Asia/Kuala_Lumpur')::date - 2, 'YYYY-MM-DD');
  for k, od in select e.key, e.value from jsonb_each(old.data->'days') e loop
    if k collate "C" < since collate "C" or jsonb_typeof(od) is distinct from 'object' or jsonb_typeof(od->'rc') is distinct from 'object' then continue; end if;
    cut := coalesce(od->'rc'->>'at', '');
    if cut = '' then continue; end if;
    nd := days->k;
    if jsonb_typeof(nd) = 'object' and (coalesce(nd->'rc'->>'at', '') collate "C" >= cut collate "C" or coalesce(nd->'sent'->>'at', '') collate "C" > cut collate "C") then continue; end if;
    days := jsonb_set(days, array[k], od, true);
  end loop;
  new.data := jsonb_set(new.data, '{days}', days, true);
  return new;
end $$;
drop trigger if exists records_ratecut_keep on public.records;
create trigger records_ratecut_keep before update on public.records
  for each row when (new.coll = 'channelRates') execute function public.ratecut__keep_days();

create or replace function public.ratecut__keep_prices() returns trigger
language plpgsql set search_path = '' as $$
declare cuts jsonb; run jsonb; e jsonb; ov jsonb; nv jsonb; today text; u text; d text; o jsonb; n jsonb;
begin
  if new.key <> 'priceOverrides' or auth.uid() is null then return new; end if;
  ov := old.data->'v'; nv := new.data->'v';
  if jsonb_typeof(ov) is distinct from 'object' or jsonb_typeof(nv) is distinct from 'object' then return new; end if;
  select b.data->'v' into cuts from public.blobs b where b.org_id = new.org_id and b.key = 'rateCuts';
  if jsonb_typeof(cuts) is distinct from 'array' then return new; end if;
  today := to_char((now() at time zone 'Asia/Kuala_Lumpur')::date, 'YYYY-MM-DD');
  for run in select x from jsonb_array_elements(cuts) x loop
    if jsonb_typeof(run) is distinct from 'object' or jsonb_typeof(run->'undoneAt') = 'string' or jsonb_typeof(run->'units') is distinct from 'array'
       or coalesce(run->>'to', '') collate "C" < today collate "C" then continue; end if;
    for e in select y from jsonb_array_elements(run->'units') y loop
      if jsonb_typeof(e) is distinct from 'array' or jsonb_typeof(e->3) is distinct from 'number' then continue; end if;
      u := e->>0; d := e->>1;
      if u is null or d is null or d collate "C" < today collate "C" then continue; end if;
      o := ov->u->d; n := nv->u->d;
      -- the saved price is still the cut's, and the new copy has the price from before the cut: an app that had not seen it
      if jsonb_typeof(o) is distinct from 'number' or abs((o #>> '{}')::numeric - (e->>3)::numeric) >= 0.005 then continue; end if;
      if (n is null and jsonb_typeof(e->2) is distinct from 'number')
         or (jsonb_typeof(n) = 'number' and jsonb_typeof(e->2) = 'number' and abs((n #>> '{}')::numeric - (e->>2)::numeric) < 0.005) then
        if jsonb_typeof(nv->u) is distinct from 'object' then nv := jsonb_set(nv, array[u], '{}'::jsonb, true); end if;
        nv := jsonb_set(nv, array[u, d], o, true);
      end if;
    end loop;
  end loop;
  new.data := jsonb_set(new.data, '{v}', nv, true);
  return new;
end $$;
drop trigger if exists blobs_ratecut_keep on public.blobs;
create trigger blobs_ratecut_keep before update on public.blobs
  for each row when (new.key = 'priceOverrides') execute function public.ratecut__keep_prices();
