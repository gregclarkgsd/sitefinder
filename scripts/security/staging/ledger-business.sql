-- Private PostgreSQL 17 rehearsal only. The migration files run during
-- bootstrap, never as part of the CLI history repair.
do $$ begin
  if current_database()<>'sf_ci' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from auth.users)
    or exists(select from public.ccs_projects) or exists(select from pg_extension where extname in ('pg_cron','pg_net'))
    or to_regclass('public.tenants') is not null
    then raise exception 'Requires empty frozen offline fixture'; end if;
end $$;
insert into auth.users(id,email,email_confirmed_at)
  values('10000000-0000-4000-8000-000000000001','operator@example.test',now());
insert into public.ccs_projects(project_id,project_name,payload_hash,marker_email,discovered_after_baseline)
  values('site42','Old site','fixture','buyer@example.test',false),
        ('site43','New site','fixture','other@example.test',true);
insert into public.ccs_project_schedule(project_id,site_start_date,site_end_date)
  select project_id,'2026-11-01','2027-10-01' from public.ccs_projects;
insert into public.outreach_leads(project_id,project_name,recipient_email,status,sent_at,gmail_message_id)
  values('site42','Old site','buyer@example.test','suppressed',now(),'fictional');
insert into public.outreach_communications(project_id,outreach_lead_id,direction,channel,status,recipient_email,created_by)
  select project_id,id,'outbound','email','sent',recipient_email,(select id from auth.users)
  from public.outreach_leads where project_id='site42';
insert into public.outreach_suppressions(email,reason,created_by)
  select 'buyer@example.test','fixture',id from auth.users;
insert into public.project_notes(project_id,project_name,note,updated_by)
  select 'site42','Old site','Keep this note',id from auth.users;
do $$ begin
  if (select count(*) from public.outreach_leads)<>2
    or not exists(select from public.outreach_leads where project_id='site43' and status='queued')
    or (select count(*) from public.outreach_communications)<>1
    then raise exception 'Legacy queue fixture not representative'; end if;
end $$;
