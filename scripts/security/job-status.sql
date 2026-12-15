-- Separate live approval required. Read only schedule metadata, never job
-- commands, usernames, return messages, request headers or response bodies.
-- Compare with the two daily slots recorded on 13 December. A successful
-- scheduler entry does not establish downstream delivery or permissions.
with visibility as (
  select count(*) = 2 and bool_and(
    c.relkind = 'r' and c.relpersistence = 'p' and not pg_catalog.row_security_active(c.oid)
    and not exists (select from pg_catalog.pg_inherits i
                    where i.inhparent=c.oid or i.inhrelid=c.oid)
  ) as complete
  from pg_catalog.pg_class c where c.oid in ('cron.job'::regclass,'cron.job_run_details'::regclass)
), snapshot as (
  select statement_timestamp() as captured,
    coalesce(current_setting('cron.timezone',true) in ('GMT','UTC'),false) as utc,
    coalesce(current_setting('cron.launch_active_jobs',true)='on',false) as launching
), expected(label,jobname,schedule,slot) as (
  values ('import','nightly-ccs-project-sync','0 2 * * *',time '02:00'),
         ('watch','renew-gmail-watches-daily','15 3 * * *',time '03:15')
), jobs as materialized (
  select j.jobid,j.jobname::text,j.schedule,j.active
  from cron.job j where (select complete from visibility)
), checked as (
  select e.label,j.jobid,s.captured,s.utc,s.launching,
    j.active is true and j.schedule=e.schedule as matching,
    count(j.jobid) over (partition by e.label) as copies,
    (((s.captured at time zone 'UTC')::date -
      case when (s.captured at time zone 'UTC')::time < e.slot then 1 else 0 end)
      + e.slot) at time zone 'UTC' as due
  from expected e cross join snapshot s left join jobs j using(jobname)
), results as (
  select c.label,
    case when c.copies=0 then 'missing'
         when c.copies>1 then 'duplicate'
         when c.matching is not true then 'schedule_or_state_changed'
         when not c.utc or not c.launching then 'check_settings'
         when r.uncertain then 'time_uncertain'
         when r.unfinished then 'check_run'
         when r.runs=0 then 'no_recent_run'
         when r.runs>1 then 'multiple_runs'
         when r.started>=c.due+interval '1 minute' then 'off_schedule'
         when r.finished is not true then 'check_run'
         else 'scheduler_succeeded' end as result
  from checked c left join lateral (
    select count(*) as runs, min(d.start_time) as started,
      bool_or(d.end_time is null) as unfinished,
      bool_or(d.start_time is null or d.start_time>c.captured
              or d.end_time>c.captured or d.end_time<d.start_time) as uncertain,
      bool_and(d.status='succeeded' and d.end_time is not null) as finished
    from cron.job_run_details d
    where d.jobid=c.jobid and (d.start_time>=c.due or d.start_time is null or d.end_time is null)
  ) r on true
)
select case when (select complete from visibility) is not true
  then jsonb_build_object('visible',false)
  else jsonb_build_object(
    'visible',true,'utc',s.utc,'launching',s.launching,
    'captured',s.captured,'total', (select count(*) from jobs),
    'unexpected_active',(select count(*) from jobs j where j.active is not false
                         and not exists (select from expected e where e.jobname=j.jobname)),
    'checks',(select jsonb_object_agg(label,result) from results))
  end as scheduler_review
from snapshot s;
