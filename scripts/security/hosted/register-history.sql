-- Synthetic staging extension ONLY. Apply atomically after token-expiry.sql
-- and before worker activation. No queue triggers, deliveries or client writes.
do $$
begin
  if (select count(*) from public.tenants)<>2
    or (select count(*) from public.ccs_projects)<>2
    or (select count(*) from public.ccs_projects p join public.tenants t on t.id=p.tenant_id
      where p.project_id='42' and (p.tenant_id,t.slug,p.project_name) in (
        ('20000000-0000-4000-8000-000000000001','alder-test','Alder Mill'),
        ('20000000-0000-4000-8000-000000000002','birch-test','Birch Hall')))<>2
    or (select count(*) from auth.users)<>5
    or exists(select from auth.users where email is null or
      email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example[.]test$')
    or exists(select from auth.sessions)
    or exists(select from public.research_workers where expires_at>statement_timestamp())
    or exists(select from public.research_runs where status in ('running','queued'))
    or exists(select from pg_trigger where tgrelid='public.ccs_projects'::regclass and not tgisinternal)
    or to_regprocedure('sitefinder_authz.session_current()') is null
    then raise exception 'Expected idle synthetic projects only'; end if;
end $$;

alter table public.ccs_projects
  add column detail_last_checked_at timestamptz,
  add column first_seen_at timestamptz,
  add column last_changed_at timestamptz,
  add column discovered_after_baseline boolean not null default false,
  add column marker_email text,
  add column outreach_disposition text not null default 'open';

create table public.lead_tracking (
  tenant_id uuid not null, project_id text not null, stage text not null, next_action_at timestamptz,
  primary key(tenant_id,project_id),
  foreign key(tenant_id,project_id) references public.ccs_projects(tenant_id,project_id)
);
create table public.outreach_leads (
  tenant_id uuid not null, project_id text not null, id uuid primary key default gen_random_uuid(),
  status text not null, recipient_email text, sent_at timestamptz, last_reply_at timestamptz,
  gmail_message_id text, gmail_thread_id text, last_bounce_at timestamptz, last_unsubscribe_at timestamptz,
  next_follow_up_at timestamptz, follow_up_enabled boolean not null default false, follow_up_step integer not null default 0,
  unique(tenant_id,project_id,id),
  foreign key(tenant_id,project_id) references public.ccs_projects(tenant_id,project_id)
);
create table public.outreach_communications (
  tenant_id uuid not null, project_id text not null, id uuid primary key default gen_random_uuid(),
  outreach_lead_id uuid, channel text not null, direction text not null, status text not null,
  occurred_at timestamptz not null, sender_email text, recipient_email text,
  foreign key(tenant_id,project_id) references public.ccs_projects(tenant_id,project_id),
  foreign key(tenant_id,project_id,outreach_lead_id) references public.outreach_leads(tenant_id,project_id,id)
);
create index communications_by_job on public.outreach_communications(tenant_id,project_id,outreach_lead_id);
create table public.outreach_suppressions (
  tenant_id uuid not null references public.tenants(id), id uuid primary key default gen_random_uuid(),
  email text not null,unique(tenant_id,email)
);

do $$
declare
  relation text;
  a uuid:='20000000-0000-4000-8000-000000000001';
  b uuid:='20000000-0000-4000-8000-000000000002';
begin
  foreach relation in array array['lead_tracking','outreach_leads','outreach_communications','outreach_suppressions'] loop
    execute format('alter table public.%I enable row level security',relation);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',relation);
    execute format('grant select on public.%I to authenticated',relation);
    execute format('create policy member_history on public.%I for select to authenticated
      using (sitefinder_authz.session_current() and sitefinder_authz.is_tenant_member(tenant_id))',relation);
  end loop;
  update public.ccs_projects set
    detail_last_checked_at=now()-interval '2 hours',
    first_seen_at=now()-case when tenant_id=a then interval '1 day' else interval '20 days' end,
    last_changed_at=now()-case when tenant_id=a then interval '1 day' else interval '20 days' end,
    discovered_after_baseline=true,marker_email=case when tenant_id=a then 'alternate@example.test' else 'site@example.test' end
    where tenant_id in (a,b) and project_id='42';
  insert into public.lead_tracking values(b,'42','contacted',now()-interval '1 day');
  insert into public.outreach_communications(tenant_id,project_id,channel,direction,status,occurred_at)
    values(b,'42','phone','outbound','logged',now()-interval '3 days');
  -- A suppression in Birch must not hide an untouched job in Alder.
  insert into public.outreach_suppressions(tenant_id,email) values(b,'alternate@example.test');
end $$;
notify pgrst,'reload schema';
