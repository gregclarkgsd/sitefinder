-- Receive only typed synthetic history over stdin. No public or durable rows.
\set ON_ERROR_STOP on
begin;
set local search_path=pg_catalog;
set local statement_timeout='10s';
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or current_user<>'sf_history_review'
    or current_user<>session_user or has_database_privilege('sf_history','connect')
    or has_schema_privilege('public','create') or has_table_privilege('public.ccs_projects','select,insert')
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    then raise exception 'Not an isolated review connection'; end if;
end $$;

create temporary table held (
  kind text not null check(kind in ('project','lead','reply','communication','link','enrichment',
    'suppression','tracking','note','task','save')),
  token uuid primary key, project uuid, lead uuid,
  raw boolean, marker_hold boolean, paired boolean, incomplete boolean, recipient_hold boolean,
  activity text check(activity in ('call','reply','outbound','unknown')),
  party_hold boolean,
  ownership text check(ownership in ('consistent','conflict','missing','inactive','disputed','restricted','unreviewed')),
  check ((kind='project')=(ownership is not null)),
  check ((kind='project')=(raw is not null) and (kind='project')=(marker_hold is not null)),
  check ((kind='lead')=(paired is not null) and (kind='lead')=(incomplete is not null)
    and (kind='lead')=(recipient_hold is not null)),
  check ((kind='communication')=(activity is not null) and (kind='communication')=(party_hold is not null))
) on commit drop;
\copy pg_temp.held from pstdin with (format csv)

select encode(sha256(convert_to(
  string_agg(token::text||':'||ownership||':'||raw::int||':'||marker_hold::int,',' order by token),
  'UTF8')),'hex') is not distinct from :'decision_digest' as matched
from pg_temp.held where kind='project'
\gset
\if :matched
\else
  do $$ begin raise exception 'Project decision mismatch'; end $$;
\endif

do $$ declare summary record;
begin
  if (select count(*) from pg_temp.held)<>3932
    or (select count(distinct kind) from pg_temp.held)<>11
    or exists(select from pg_temp.held x left join pg_temp.held p on p.token=x.project
      left join pg_temp.held l on l.token=x.lead
      where (x.project is not null and p.kind is distinct from 'project')
        or (x.lead is not null and (l.kind is distinct from 'lead' or l.project is distinct from x.project)))
    then raise exception 'Incomplete or inconsistent history'; end if;
  if (select jsonb_object_agg(ownership,n) from (
        select ownership,count(*) as n from pg_temp.held where kind='project' group by ownership
      ) totals) is distinct from
      '{"consistent":4,"conflict":5,"missing":2,"inactive":1,"disputed":3,"restricted":1,"unreviewed":1984}'::jsonb
    then raise exception 'Unexpected attribution categories'; end if;
  with jobs as (
    select p.token,p.raw,bool_or(l.paired) as sent,
      p.marker_hold or coalesce(bool_or(coalesce(l.recipient_hold,l.party_hold)),false) as blocked
    from pg_temp.held p left join pg_temp.held l on p.token=l.project and l.kind in ('lead','communication')
    where p.kind='project' group by p.token
  )
  select count(*) as total,count(*) filter(where raw) as raw_count,
    count(*) filter(where sent) as paired_count,count(*) filter(where blocked) as blocked_count,
    count(*) filter(where sent and blocked) as overlap_count into summary from jobs;
  if (summary.total,summary.raw_count,summary.paired_count,summary.blocked_count,summary.overlap_count)
    is distinct from (2000::bigint,2000::bigint,3::bigint,9::bigint,2::bigint)
    then raise exception 'Unexpected project evidence totals'; end if;
end $$;
\if :interrupt
  \echo disconnect
  \quit
\endif
rollback;
\echo rolled back
