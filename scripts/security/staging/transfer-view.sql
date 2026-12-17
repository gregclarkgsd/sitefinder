-- Run under the two caller identities, inside the rollback transaction.
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or current_user<>'authenticated'
    or to_regclass('pg_temp.expected_pairs') is null
    then raise exception 'Requires isolated register rehearsal'; end if;
end $$;
\if :{?feed_replay}
  \set changes 'last_changed_at,last_change_evidence,last_contractor_change_at,'
\else
  \set changes 'last_changed_at,'
\endif
select 'REGISTER_FIXTURE:'||jsonb_build_object(
  'reader',(select auth.uid()),
  'identity',(select jsonb_build_object('workspace_id',t.id,'workspace_name',t.name,'role',m.role)
    from public.tenant_members m join public.tenants t on t.id=m.tenant_id
    where m.user_id=(select auth.uid())),
  'ccs_projects',(select coalesce(jsonb_agg(p),'[]') from (select tenant_id,project_id,is_active,source_data,
    -- Mirror both PostgREST projections without exporting the detail blob.
    detail_data->'SiteClosed' as closed,
    case when jsonb_typeof(detail_data)='object'
      then jsonb_build_object('SiteClosed',detail_data->'SiteClosed') end as detail_data,
    site_closed,detail_last_checked_at,first_seen_at,:changes discovered_after_baseline,marker_email,outreach_disposition
    from public.ccs_projects) p),
  'outreach_suppressions',(select jsonb_agg(s) from (select tenant_id,id,email from public.outreach_suppressions) s),
  'outreach_communications',(select coalesce(jsonb_agg(c),'[]') from (select tenant_id,id,project_id,channel,direction,
    status,occurred_at from public.outreach_communications) c),
  'lead_tracking',(select coalesce(jsonb_agg(t),'[]') from (select tenant_id,project_id,stage,next_action_at,
    assigned_to,assigned_email,updated_at from public.lead_tracking) t),
  'project_tasks',(select coalesce(jsonb_agg(t),'[]') from (select tenant_id,id,project_id,completed,completed_at,created_at,updated_at,due_date from public.project_tasks) t),
  'outreach_leads',(select coalesce(jsonb_agg(l),'[]') from (select tenant_id,id from public.outreach_leads) l)
)::text;
\unset changes
