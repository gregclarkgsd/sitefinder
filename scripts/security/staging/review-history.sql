-- Receive only typed synthetic history over stdin. Never write application rows.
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
\set history_closed false
\ir history-access.sql

create temporary table held (like history_hold.shape including all) on commit drop;
\copy pg_temp.held from pstdin with (format csv)
\set held_relation pg_temp.held
\ir history-digest.sql

do $$ declare summary record;
begin
  if (select count(*) from pg_temp.held)<>11184
    or (select count(distinct kind) from pg_temp.held)<>11
    or exists(select from pg_temp.held x left join pg_temp.held p on p.token=x.project
      left join pg_temp.held l on l.token=x.lead
      where (x.project is not null and p.kind is distinct from 'project')
        or (x.lead is not null and (l.kind is distinct from 'lead' or l.project is distinct from x.project)))
    then raise exception 'Incomplete or inconsistent history'; end if;
  if (select jsonb_object_agg(ownership,n) from (
        select ownership,count(*) as n from pg_temp.held where kind='project' group by ownership
      ) totals) is distinct from
      '{"consistent":4,"conflict":5,"missing":92,"inactive":1,"disputed":5,"restricted":1,"unreviewed":1892}'::jsonb
    then raise exception 'Unexpected attribution categories'; end if;
  if (select count(*) from pg_temp.held where entity in ('company','person') and project is null)<>3502
    or (select count(*) from pg_temp.held where entity='project' and project is not null)<>1600
    or (select count(*) from pg_temp.held where missing_creator and kind='lead')<>1978
    or (select count(*) from pg_temp.held where missing_creator and kind='communication')<>83
    or (select count(*) from pg_temp.held where missing_creator and kind='suppression')<>82
    then raise exception 'Unexpected unassigned links or authors'; end if;
  if (select count(*) from pg_temp.held where buyer_history)<>67
    or (select count(*) from pg_temp.held p where p.buyer_history and not p.marker_hold
      and not exists(select from pg_temp.held l where l.project=p.token
        and l.kind in ('lead','communication')))<>4
    then raise exception 'Unexpected buyer review signals'; end if;
  if (select count(*) from pg_temp.held where dispatch_review)<>5
    or (select count(*) from pg_temp.held where dispatch_review and paired)<>3
    or (select count(*) from pg_temp.held where dispatch_review and incomplete)<>2
    or exists(select from pg_temp.held where paired and incomplete)
    then raise exception 'Unexpected dispatch evidence'; end if;
  if (select count(*) from pg_temp.held where reply_review)<>81
    or (select count(*) from pg_temp.held where reply_review and paired)<>80
    or (select count(*) from pg_temp.held where reply_review and incomplete)<>1
    or (select count(*) from pg_temp.held r join pg_temp.held l on l.token=r.lead
      where r.kind='reply' and l.reply_review)<>79
    then raise exception 'Unexpected reply evidence'; end if;
  if (select count(*) from pg_temp.held where kind='lead' and bounce_review)<>5
    or (select count(*) from pg_temp.held where bounce_review and paired)<>4
    or (select count(*) from pg_temp.held where bounce_review and incomplete)<>1
    or (select count(*) from pg_temp.held where bounce_review and recipient_hold)<>1
    or (select count(*) from pg_temp.held where kind='communication' and bounce_review)<>2
    or (select count(*) from pg_temp.held m join pg_temp.held l on l.token=m.lead
        where m.kind='communication' and m.bounce_review and l.bounce_review)<>1
    or exists(select from pg_temp.held m join pg_temp.held l using(project)
        where m.kind='communication' and m.bounce_review and l.kind='lead'
          and l.bounce_review and l.token is distinct from m.lead)
    then raise exception 'Unexpected bounce review evidence'; end if;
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
    is distinct from (2000::bigint,2000::bigint,1403::bigint,89::bigint,82::bigint)
    then raise exception 'Unexpected project evidence totals'; end if;
end $$;
-- Single sealed rehearsal: even a retry with all-new tokens must stop.
insert into history_hold.batch(digest) values (decode(:'decision_digest','hex'));
insert into history_hold.records select * from pg_temp.held;
\if :interrupt
  \echo disconnect
  \quit
\endif
\if :persist
  commit;
  \echo held
\else
  rollback;
  \echo rolled back
\endif
