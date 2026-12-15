\set ON_ERROR_STOP on
begin isolation level repeatable read read only;
set local search_path=pg_catalog;
set local statement_timeout='10s';
do $$ begin
  if current_database() not in ('sf_restore','sf_archive') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or current_user<>'sf_history_audit'
    or current_user<>session_user or has_database_privilege('sf_history','connect')
    or exists(select from pg_publication_tables where schemaname='history_hold')
    then raise exception 'Not a private audit'; end if;
  if exists(
    select from pg_class c, pg_roles r
    where c.relnamespace='history_hold'::regnamespace and c.relkind='r'
      and (not c.relrowsecurity or
        (r.rolname in ('anon','authenticated','service_role','sf_history_reader','sf_mask_owner') and (
          has_schema_privilege(r.oid,c.relnamespace,'usage,create')
          or has_any_column_privilege(r.oid,c.oid,'select,insert,update,references')
          or has_table_privilege(r.oid,c.oid,'delete,truncate,trigger')))
        or (r.rolname=current_user and (
          has_schema_privilege(r.oid,c.relnamespace,'create')
          or has_any_column_privilege(r.oid,c.oid,'insert,update,references')
          or has_table_privilege(r.oid,c.oid,'delete,truncate,trigger')))
        or (r.rolname='sf_history_review' and c.relname<>'shape'
          and has_any_column_privilege(r.oid,c.oid,'select')))
  ) then raise exception 'Unexpected history permissions'; end if;
end $$;
\set history_closed :sealed
\ir history-access.sql
\if :sealed
  do $$ begin
    if exists(select from pg_roles where rolname='sf_history_review' and rolcanlogin)
      or has_schema_privilege('sf_history_review','history_hold','usage,create')
      or exists(select from pg_class where relnamespace='history_hold'::regnamespace
        and relkind='r' and has_any_column_privilege('sf_history_review',oid,'insert,update'))
      or exists(select from pg_policies where schemaname='history_hold' and cmd<>'SELECT')
      then raise exception 'Intake still open'; end if;
  end $$;
\endif
\if :empty
  select not exists(select from history_hold.batch) and not exists(select from history_hold.records);
\else
  \set held_relation history_hold.records
  \ir history-digest.sql
  select count(*)=1 and bool_and(encode(digest,'hex')=:'decision_digest')
    from history_hold.batch;
\endif
rollback;
