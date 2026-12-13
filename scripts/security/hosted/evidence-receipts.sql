-- Synthetic staging only, after token-expiry.sql, before binding the workers.
do $$ begin
  if (select count(*) from public.tenants)<>2 or
     (select count(*) from public.tenants where (id,slug) in
        (('20000000-0000-4000-8000-000000000001','alder-test'),
         ('20000000-0000-4000-8000-000000000002','birch-test')))<>2 or
     (select count(*) from public.tenant_members)<>4 or
     (select count(*) from auth.users)<>5 or
     exists(select from auth.users where email is null or
       email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example\.test$') or
     exists(select from auth.sessions) or
     exists(select from public.research_workers where expires_at>statement_timestamp()) or
     exists(select from public.research_runs where status in ('running','queued')) or
     exists(select from pg_policies where schemaname='storage') or
     to_regprocedure('sitefinder_authz.session_current()') is null
    then raise exception 'Expected idle synthetic staging'; end if;
end $$;

-- This schema is not exposed to PostgREST. Store no second copy of evidence.
create table sitefinder_authz.evidence_receipts (
  tenant_id uuid not null,
  run_id uuid not null,
  kind text not null check(kind in ('candidate','event')),
  evidence_key text not null check(length(evidence_key) between 1 and 240),
  binding_id uuid not null,
  digest bytea not null check(octet_length(digest)=32),
  primary key(tenant_id,run_id,kind,evidence_key),
  foreign key (tenant_id,run_id) references public.research_runs(tenant_id,id) on delete cascade
);
alter table sitefinder_authz.evidence_receipts enable row level security;
revoke all on sitefinder_authz.evidence_receipts from public,anon,authenticated,service_role;
grant select,insert on sitefinder_authz.evidence_receipts to authenticated;
create policy receipt_read on sitefinder_authz.evidence_receipts for select to authenticated
  using (binding_id=(select binding_id from public.research_workers)
    and sitefinder_authz.active_research(tenant_id,run_id));
create policy receipt_insert on sitefinder_authz.evidence_receipts for insert to authenticated
  with check (binding_id=(select binding_id from public.research_workers)
    and sitefinder_authz.active_research(tenant_id,run_id));

-- Only normalized API evidence, without generated timestamps or human fields.
-- Both inserts are one transaction. The run's share lock serializes against
-- stopping/completion. The unique receipt key arbitrates simultaneous retries.
create function public.workspace_research_evidence(t uuid, kind text, payload jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  r uuid := (payload->>'run_id')::uuid;
  task uuid := (payload->>'task_id')::uuid;
  binding uuid;
  k text;
  fingerprint bytea;
begin
  if jsonb_typeof(payload) is distinct from 'object' or auth.uid() is null then return false; end if;
  select j.worker_binding into binding from public.research_runs j
    join public.research_workers w on w.tenant_id=j.tenant_id and w.binding_id=j.worker_binding
    where j.tenant_id=t and j.id=r and j.status='running' and w.user_id=auth.uid()
    for share of j;
  if not found then return false; end if;
  if kind='candidate' then
    if payload - array['id','run_id','task_id','external_candidate_id','company_id','name',
       'job_title','role_category','source_kind','source_url','evidence_excerpt','crm_comparison',
       'email_status','confidence'] <> '{}'::jsonb then return false; end if;
    k:=payload->>'external_candidate_id';
  elsif kind='event' then
    if payload - array['run_id','task_id','sequence','event_type','message','source_url','created_at']
        <> '{}'::jsonb or (payload->>'sequence')::integer<1 then return false; end if;
    k:=(payload->>'sequence')::integer::text;
  else return false;
  end if;
  fingerprint:=sha256(convert_to(payload::text,'UTF8'));
  insert into sitefinder_authz.evidence_receipts(tenant_id,run_id,kind,evidence_key,binding_id,digest)
    values(t,r,kind,k,binding,fingerprint) on conflict do nothing;
  if not found then
    return exists(select from sitefinder_authz.evidence_receipts e
      where e.tenant_id=t and e.run_id=r and e.kind=$2 and e.evidence_key=k
        and e.binding_id=binding and e.digest=fingerprint);
  end if;
  if kind='candidate' then
    insert into public.research_candidates(tenant_id,id,run_id,task_id,external_candidate_id,company_id,
      name,job_title,role_category,source_kind,source_url,evidence_excerpt,crm_comparison,email_status,confidence)
      values(t,(payload->>'id')::uuid,r,task,k,payload->>'company_id',payload->>'name',
        payload->>'job_title',payload->>'role_category',payload->>'source_kind',payload->>'source_url',
        payload->>'evidence_excerpt',payload->>'crm_comparison',payload->>'email_status',
        (payload->>'confidence')::numeric);
  else
    insert into public.research_events(tenant_id,run_id,task_id,sequence,event_type,message,source_url,created_at)
      values(t,r,task,k::integer,payload->>'event_type',payload->>'message',payload->>'source_url',
        coalesce((payload->>'created_at')::timestamptz,statement_timestamp()));
  end if;
  return true;
end $$;
revoke all on function public.workspace_research_evidence(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.workspace_research_evidence(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
