-- Read-only acceptance on the frozen database AND on the restored copy.
set transaction read only;
set local search_path=pg_catalog;
do $$ begin
  if current_database() not in ('sf_recovery','sf_incident') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or to_regclass('public.tenants') is not null
    or exists(select from pg_extension where extname in ('pg_cron','pg_net'))
    then raise exception 'Expected the private handler fixture'; end if;
  if exists (
    select from pg_class c cross join pg_roles r
    where r.rolname in ('anon','authenticated','service_role')
      and c.relnamespace in ('public'::regnamespace,'legacy_dispatch'::regnamespace)
      and ((c.relkind in ('r','p','v','m') and (
        has_table_privilege(r.oid,c.oid,'delete,truncate,trigger,maintain')
        or has_any_column_privilege(r.oid,c.oid,'insert,update,references')
        or (has_any_column_privilege(r.oid,c.oid,'select') and
          (r.rolname='service_role' or c.oid<>'public.ccs_project_schedule'::regclass))))
        or (c.relkind='S' and has_sequence_privilege(r.oid,c.oid,'select,usage,update')))
  ) or exists (
    select from pg_proc p cross join pg_roles r
      where r.rolname in ('anon','authenticated','service_role')
        and p.pronamespace='public'::regnamespace and has_function_privilege(r.oid,p.oid,'execute')
  ) or exists(select from pg_publication_tables where schemaname='legacy_dispatch')
    then raise exception 'Restored writer or private access remains'; end if;
  if (select count(*) from legacy_dispatch.receipts)<>1
    or (select count(*) from legacy_dispatch.pending)<>1
    or (select count(*) from public.outreach_communications)<>1
    or (select count(*) from public.outreach_leads where status='reconciliation_required')<>1
    or not exists (
      select from legacy_dispatch.pending p
      join legacy_dispatch.receipts r using(lead_id,sender,recipient,actor,project_id,approved_at)
      join public.outreach_leads l on l.id=p.lead_id and l.project_id=p.project_id
      join public.outreach_communications c on c.outreach_lead_id=l.id and c.provider_message_id=r.message_id
      where p.claimed_step=1 and p.prior_message=r.message_id and r.step=0
        and l.status='reconciliation_required' and l.send_claimed_at=p.claimed_at
        and l.follow_up_step=p.claimed_step and r.message_id='fixture-receipt')
    then raise exception 'Unconfirmed follow-up evidence incomplete'; end if;
  if (select count(*) from public.outreach_suppressions)<>1 or not exists (
      select from legacy_dispatch.pending p
      join public.outreach_suppressions s on s.email=p.recipient and s.source='gmail-reply'
      join public.outreach_mailbox_state m on m.mailbox_email=p.sender and m.connected_by=p.actor
      where m.gmail_history_id='123' and m.watch_expiration<=now() and m.last_error is not null)
    then raise exception 'Late opt-out or pending cursor lost'; end if;
end $$;
set local role anon;
select count(*) from public.ccs_project_schedule where is_active;
