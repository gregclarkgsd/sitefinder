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
        or has_function_privilege(oid,'history_export.reviewed_recovery_schema()','execute')
        or has_table_privilege(oid,'history_export.masked','select')
        or pg_has_role(oid,'sf_mask_owner','member')))
    or has_database_privilege(current_database(),'create,temp')
    or has_schema_privilege('history_export','create')
    or exists(select from pg_class c where c.relnamespace in
      ('public'::regnamespace,'auth'::regnamespace,'history_input'::regnamespace)
      and c.relkind in ('r','p','v','m','f')
      and (has_table_privilege('sf_mask_owner',c.oid,'delete,truncate,trigger,maintain')
        or has_any_column_privilege('sf_mask_owner',c.oid,'insert,update,references')))
    or not exists(select from pg_proc where oid='history_export.reviewed_recovery_schema()'::regprocedure
      and proowner='sf_mask_owner'::regrole and not prosecdef and provolatile='s'
      and proconfig=array['search_path=pg_catalog'])
    or not exists(select from pg_class where oid='history_export.masked'::regclass
      and relkind='v' and relowner='sf_mask_owner'::regrole
      and 'security_barrier=true'=any(reloptions))
    or exists(select from pg_class c where c.relnamespace in
      ('public'::regnamespace,'auth'::regnamespace,'history_input'::regnamespace)
      and c.relkind in ('r','p','v','m','f')
      and (has_table_privilege(c.oid,'delete,truncate,trigger,maintain')
        or has_any_column_privilege(c.oid,'select,insert,update,references')))
    then raise exception 'Not an isolated history reader'; end if;
  -- Independent of the grants used to construct the fictional source.
  -- Compare effective access in both directions, not a sample of denied
  -- fields. A whole-table grant would include future unreviewed columns.
  if exists (
    with approved(relation,fields) as (values
      ('auth.users','id,email,email_confirmed_at,deleted_at,banned_until,is_anonymous'),
      ('history_input.staff','actor,team,reviewed'),
      ('history_input.decisions','project_id,team,reviewed,source_allowed'),
      ('public.ccs_projects','project_id,marker_email,source_data,detail_data,detail_error'),
      ('public.outreach_leads','id,project_id,recipient_email,status,sent_at,gmail_message_id,last_unsubscribe_at,created_by,updated_by,approved_by,send_claimed_at,send_error,reply_message_id,reply_outcome,last_reply_at,last_bounce_at'),
      ('public.outreach_communications','project_id,outreach_lead_id,channel,status,direction,occurred_at,sender_email,recipient_email,created_by'),
      ('public.outreach_reply_outcomes','project_id,outreach_lead_id'),
      ('public.outreach_suppressions','email,created_by'),
      ('public.saved_projects','project_id,saved_by'),
      ('public.project_notes','project_id,updated_by'),
      ('public.project_tasks','project_id,created_by,updated_by,assigned_email'),
      ('public.lead_tracking','project_id,updated_by,assigned_to,assigned_email'),
      ('public.attio_sync_links','project_id,entity_type'),
      ('public.ccs_project_enrichment','project_id')
    ), expected as (
      select relation,unnest(string_to_array(fields,',')) as field from approved
    ), actual as (
      select n.nspname||'.'||c.relname as relation,a.attname::text as field,
        has_table_privilege('sf_mask_owner',c.oid,'select') as unrestricted
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
      where n.nspname in ('public','auth','history_input') and c.relkind in ('r','p','v','m','f')
        and has_column_privilege('sf_mask_owner',c.oid,a.attnum,'select')
    )
    select from actual full join expected using(relation,field)
    where actual.unrestricted or actual.field is null or expected.field is null
  ) then raise exception 'Unreviewed history column permissions'; end if;
end $$;
\set history_closed false
\ir history-access.sql
-- The only output on invalid source input is one error item, never a batch.
select item from history_export.masked;
rollback;
