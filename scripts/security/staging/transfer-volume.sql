-- Fictional volume extension, only included by the all-raw test.
-- Rounded counts, generated keys and reserved addresses; no external input.
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or to_regclass('pg_temp.source_decisions') is null
    or (select count(*) from public.ccs_projects)<>27
    then raise exception 'Expected disposable legacy fixture'; end if;
end $$;
insert into public.ccs_projects(project_id,project_name,payload_hash,discovered_after_baseline,marker_email)
  select 'sample-'||n,'canary','fixture',false,'site-'||n||'@example.test'
  from generate_series(1,2000) n;
insert into pg_temp.source_decisions
  select 'sample-'||n,case when n%2=0 then 'alpha' else 'beta' end,true,true
  from generate_series(1,2000) n;
insert into public.ccs_project_enrichment(project_id)
  select 'sample-'||n from generate_series(1,1500) n;
insert into public.attio_sync_links(project_id,entity_type,source_key,attio_object_slug)
  select 'sample-'||n,'project','sample-'||n,'projects' from generate_series(1,1500) n
  union all select null,'company','sample-'||n,'companies' from generate_series(1,3500) n;
insert into public.outreach_suppressions(email,reason)
  select 'buyer-'||n||'@example.test','canary' from generate_series(1,80) n;
insert into public.outreach_leads(project_id,project_name,recipient_email,status)
  select project_id,project_name,marker_email,'queued' from public.ccs_projects
  where project_id like 'sample-%'
  union all select 'sample-'||n,'canary','Buyer-'||n||'@example.test','suppressed'
  from generate_series(1,40) n;
insert into public.outreach_reply_outcomes(outreach_lead_id,project_id,provider_message_id,outcome,confidence,evidence)
  select id,project_id,'canary-'||project_id,'manual_review',0,'canary'
  from public.outreach_leads where recipient_email like 'site-%' order by project_id limit 80;
insert into public.outreach_communications(project_id,direction,channel,status,occurred_at,body)
  select 'sample-'||n,'internal','phone','logged',now()-interval '1 day','canary'
  from generate_series(1,300) n;
