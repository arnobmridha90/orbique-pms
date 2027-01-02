-- 0038: the health check stops repeating itself (api/_lib/healthcheck.js).
-- health_cron(): the last run of each job by run number, which has an index. Ordering by start time read the whole run
-- history (over 120,000 rows) three times, now and then passed the 8 second limit, and the app then wrongly said that the
-- minute job, which sends the timed messages, had stopped.
-- notif__on_blob(): the bell gets a health line only when the watch says so (healthState.bellAt changes), not each time
-- the list of red items changes or an amber item comes and goes. The rest of the function is as in 0031. Safe to run again.
create or replace function public.health_cron()
returns table (jobname text, schedule text, active boolean, last_start timestamptz, last_status text, last_end timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if to_regclass('cron.job') is null or to_regclass('cron.job_run_details') is null then return; end if;
  return query execute 'select j.jobname::text, j.schedule::text, j.active, d.start_time, d.status::text, d.end_time
    from cron.job j left join lateral (select r.start_time, r.status, r.end_time from cron.job_run_details r where r.jobid = j.jobid order by r.runid desc limit 1) d on true
    order by j.jobid';
end $$;


create or replace function public.notif__on_blob() returns trigger
language plpgsql security definer set search_path = public as $$
declare h jsonb; oh jsonb;
begin
  if new.key in ('priceOverrides', 'lastMinuteDeal', 'ratePlanner', 'netFees') then
    if auth.uid() is null or (tg_op = 'UPDATE' and old.data is not distinct from new.data) then return null; end if;
    perform public.notif__add(new.org_id, 'rates:' || auth.uid() || ':' || floor(extract(epoch from now()) / 1800)::text, 'rates_changed',
      jsonb_build_object('what', new.key), jsonb_build_object('page', 'pricing'));
  elsif new.key = 'healthState' then
    h := new.data->'v'; oh := case when tg_op = 'UPDATE' then old.data->'v' else null end;
    if coalesce(h->>'bellAt', '') <> '' and h->>'bellAt' is distinct from oh->>'bellAt' then
      perform public.notif__add(new.org_id, 'health:' || (h->>'bellAt'), 'sys_health',
        jsonb_build_object('overall', h->>'overall', 'text', left(h->>'bellText', 240)), jsonb_build_object('page', 'health'));
    end if;
  end if;
  return null;
exception when others then
  raise warning 'notifications: blob % not handled: %', new.key, sqlerrm;
  return null;
end $$;
