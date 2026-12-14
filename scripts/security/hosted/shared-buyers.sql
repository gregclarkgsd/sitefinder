-- Synthetic staging only. Run as one statement. To remove, change only
-- install to false. Refuse unexpected content rather than overwriting it.
do $$
declare
  install constant boolean := true;
  expected integer := case when install then 2 else 8 end;
  changed integer;
begin
  lock table public.ccs_projects, public.outreach_leads in share row exclusive mode nowait;
  if (select count(*) from public.tenants)<>2
    or (select count(*) from public.tenant_members)<>4
    or (select count(*) from public.ccs_projects)<>expected
    or (select count(*) from public.outreach_leads)<>(case when install then 0 else 4 end)
    or (select count(*) from public.ccs_projects p join public.tenants t on p.tenant_id=t.id
      where project_id='42' and (t.id,t.slug,p.project_name) in (
        ('20000000-0000-4000-8000-000000000001','alder-test','Alder Mill'),
        ('20000000-0000-4000-8000-000000000002','birch-test','Birch Hall')))<>2
    or (select count(*) from auth.users)<>5
    or exists(select from auth.users where email is null or
      email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example[.]test$')
    or exists(select from auth.sessions)
    or exists(select from public.research_workers where expires_at>now())
    or exists(select from public.research_runs where status not in ('completed','failed','cancelled'))
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    or exists(select from pg_trigger where not tgisinternal
      and tgrelid in ('public.ccs_projects'::regclass,'public.outreach_leads'::regclass))
    or exists(select from pg_class where oid in ('public.ccs_projects'::regclass,
      'public.outreach_leads'::regclass) and not relrowsecurity)
    or to_regclass('public.outreach_mailbox_state') is not null
    then raise exception 'Expected idle isolated staging'; end if;
  if install then
    insert into public.ccs_projects(tenant_id,project_id,project_name,source_data,detail_data,
        is_active,site_closed,first_seen_at,detail_last_checked_at,discovered_after_baseline,marker_email)
      select id,n::text,title,jsonb_build_object('Name',title,'test','joint-buyer-v1'),'{}',
        n<>45,false,now()-make_interval(days=>case when n=45 then 10 else 0 end),now(),n<>45,
        case when n<>45 then 'review-'||n||'@example.test' end
      from public.tenants cross join generate_series(43,45) n
      cross join lateral (select initcap(split_part(slug,'-',1))||' Yard '||n as title) names;
    get diagnostics changed = row_count;
    if changed<>6 then raise exception 'Expected six buyer projects'; end if;
    insert into public.outreach_leads(tenant_id,project_id,id,status,recipient_email,sent_at,gmail_message_id)
      select id,'45',('50480000-0000-4000-8000-000000000'||right(id::text,1)||n)::uuid,'sent',
        U&'\202fREVIEW-'||n||U&'@example.test\feff',now()-interval '3 days',
        case when (slug='alder-test')<>(n=43) then 'joint-buyer-v1-'||n end
      from public.tenants cross join generate_series(43,44) n;
    get diagnostics changed = row_count;
    if changed<>4 then raise exception 'Expected four buyer records'; end if;
  else
    delete from public.outreach_leads l using public.tenants t,generate_series(43,44) n
      where l.tenant_id=t.id and project_id='45' and status='sent'
      and l.id=('50480000-0000-4000-8000-000000000'||right(t.id::text,1)||n)::uuid
      and recipient_email=U&'\202fREVIEW-'||n||U&'@example.test\feff'
      and sent_at is not null and gmail_thread_id is null and last_reply_at is null
      and last_bounce_at is null and last_unsubscribe_at is null and next_follow_up_at is null
      and gmail_message_id is not distinct from
        case when (slug='alder-test')<>(n=43) then 'joint-buyer-v1-'||n end;
    get diagnostics changed = row_count;
    if changed<>4 then raise exception 'Unexpected buyer records'; end if;
    delete from public.ccs_projects p using public.tenants t
      where p.tenant_id=t.id and project_id in ('43','44','45')
      and project_name=initcap(split_part(slug,'-',1))||' Yard '||project_id
      and source_data=jsonb_build_object('Name',project_name,'test','joint-buyer-v1')
      and not site_closed and is_active=(project_id<>'45')
      and marker_email is not distinct from
        case when project_id<>'45' then 'review-'||project_id||'@example.test' end
      and detail_data='{}'::jsonb;
    get diagnostics changed = row_count;
    if changed<>6 then raise exception 'Unexpected buyer projects'; end if;
  end if;
end $$;
