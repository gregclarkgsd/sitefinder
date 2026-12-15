-- Separate permission required on a live source. One snapshot of the
-- stored legacy import only. No external marker request or import trigger.
with visibility as (
  select count(*)=3 and bool_and(
    c.relkind='r' and c.relpersistence='p' and not pg_catalog.row_security_active(c.oid)
    and not exists (select from pg_catalog.pg_inherits i
                    where i.inhparent=c.oid or i.inhrelid=c.oid)
  ) as complete
  from pg_catalog.pg_class c where c.oid in (
    'public.ccs_sync_runs'::regclass,'public.ccs_projects'::regclass,
    'public.ccs_project_schedule'::regclass)
), snapshot as (
  select statement_timestamp() as captured,
    (date_trunc('day',statement_timestamp() at time zone 'UTC' - interval '2 hours')
      + interval '2 hours') at time zone 'UTC' as due
), attempts as materialized (
  -- Include older unfinished or overlapping runs. Never fall back to a
  -- previous success while the latest publication is uncertain.
  select r.started_at,r.completed_at,r.status,r.total_projects,r.new_projects,
    r.changed_projects,r.detail_projects,r.detail_errors,s.captured,s.due
  from public.ccs_sync_runs r cross join snapshot s
  where (select complete from visibility)
    and (r.started_at>=s.due or r.completed_at>=s.due or r.status='running'
      or r.completed_at is null or r.started_at is null)
), receipt as (
  select * from attempts where (select count(*) from attempts)=1
    and status='completed' and started_at>=due and completed_at between started_at and captured
    and total_projects>0 and detail_projects>0 and detail_errors>=0
    and detail_projects::bigint+detail_errors=total_projects
    and new_projects>=0 and changed_projects>=0
    and new_projects::bigint+changed_projects<=total_projects
), projects as materialized (
  select project_id collate "C" as ref,site_start_date,site_end_date,site_closed,
    detail_error is not null as failed,detail_last_checked_at,last_seen_at
  from public.ccs_projects where (select complete from visibility) and is_active
), schedule as materialized (
  select project_id collate "C" as ref,site_start_date,site_end_date,site_closed,updated_at
  from public.ccs_project_schedule where (select complete from visibility) and is_active
), spellings as (
  select ref,regexp_replace(ref,'^site','') as number
  from (select ref from projects union select ref from schedule) keys
  where ref ~ '^(site)?[1-9][0-9]{0,63}$'
), differences as (
  select count(*) filter(where p.ref is not null and s.ref is not null) as matched,
    count(*) filter(where s.ref is null) as projects_only,
    count(*) filter(where p.ref is null) as schedules_only,
    count(*) filter(where p.ref is not null and s.ref is not null and
      (p.site_start_date,p.site_end_date,p.site_closed) is distinct from
      (s.site_start_date,s.site_end_date,s.site_closed)) as schedule_conflicts,
    count(*) filter(where coalesce(p.ref,s.ref) !~ '^(site)?[1-9][0-9]{0,63}$') as noncanonical_keys
  from projects p full join schedule s using(ref)
)
select case when (select complete from visibility) is not true
  then jsonb_build_object('visible',false)
  else jsonb_build_object(
    'visible',true,'attempts_to_review',(select count(*) from attempts),
    'incomplete',(select count(*) from attempts where status is distinct from 'completed' or completed_at is null),
    'active_projects',(select count(*) from projects),
    'active_schedules',(select count(*) from schedule),
    'differences',(select to_jsonb(d) from differences d),
    'ambiguous_numbers',(select count(*) from (select number from spellings group by number having count(*)>1) aliases),
    'active_detail_errors',(select count(*) from projects where failed),
    'unknown_closure',(select count(*) from projects where site_closed is null),
    'receipt',(select jsonb_build_object(
      'total',total_projects,'new',new_projects,'changed',changed_projects,
      'details',detail_projects,'errors',detail_errors,
      'projects_outside_run',(select count(*) from projects where (last_seen_at between started_at and completed_at) is not true),
      'details_outside_run',(select count(*) from projects where (detail_last_checked_at between started_at and completed_at) is not true),
      'schedules_outside_run',(select count(*) from schedule where (updated_at between started_at and completed_at) is not true)
    ) from receipt)
  ) end as stored_import_counts;
