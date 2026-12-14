-- Private rehearsal only. Compare fictional Auth records in place. No writes.
\set ON_ERROR_STOP on
begin isolation level repeatable read read only;
set local search_path = pg_catalog;
set local statement_timeout='15s';
set local lock_timeout='2s';
do $$ begin
  if current_database()<>'sf_history' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or current_user<>'sf_history_reader'
    or current_user<>session_user or current_setting('transaction_read_only')<>'on'
    or current_setting('transaction_isolation')<>'repeatable read'
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    or exists(select from pg_roles where rolname in (current_user,'sf_mask_owner')
      and (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb
        or (rolname='sf_mask_owner' and rolcanlogin)))
    or pg_has_role('sf_mask_owner','member')
    or exists(select from pg_roles where rolname in ('anon','authenticated','service_role')
      and (has_schema_privilege(oid,'history_export','usage,create')
        or has_table_privilege(oid,'history_export.masked','select')
        or pg_has_role(oid,'sf_mask_owner','member')))
    or has_database_privilege(current_database(),'create,temp')
    or has_schema_privilege('history_export','create')
    or exists(select from pg_class c where c.relnamespace in
      ('public'::regnamespace,'auth'::regnamespace,'history_input'::regnamespace)
      and c.relkind in ('r','p','v','m','f')
      and (has_table_privilege('sf_mask_owner',c.oid,'delete,truncate,trigger,maintain')
        or has_any_column_privilege('sf_mask_owner',c.oid,'insert,update,references')))
    or has_column_privilege('sf_mask_owner','public.outreach_leads','email_body','select')
    or has_column_privilege('sf_mask_owner','public.outreach_communications','body','select')
    or has_column_privilege('sf_mask_owner','public.project_notes','note','select')
    or has_column_privilege('sf_mask_owner','public.ccs_projects','project_name','select')
    or not exists(select from pg_class where oid='history_export.masked'::regclass
      and relkind='v' and relowner='sf_mask_owner'::regrole
      and 'security_barrier=true'=any(reloptions))
    or exists(select from pg_class c where c.relnamespace in
      ('public'::regnamespace,'auth'::regnamespace,'history_input'::regnamespace)
      and c.relkind in ('r','p','v','m','f')
      and (has_table_privilege(c.oid,'delete,truncate,trigger,maintain')
        or has_any_column_privilege(c.oid,'select,insert,update,references')))
    then raise exception 'Not an isolated history reader'; end if;
end $$;
-- The only output on invalid source input is one error item, never a batch.
select item from history_export.masked;
rollback;
