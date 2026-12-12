-- Offline model only, loaded inside isolation.sql before any fixture data.
do $$
begin
  if current_database() not in ('sf_ci','sf_restore','sf_stage') or inet_server_addr() is not null
    or current_setting('listen_addresses') <> '' or exists(select from auth.users)
    then raise exception 'Empty offline staging only'; end if;
end $$;

-- Approved target list is operator-owned. Never treat a submitted domain as
-- authority to start a crawler, call a paid provider, or choose another tenant.
create table sitefinder_authz.research_targets (
  tenant_id uuid not null references public.tenants(id),
  company_id text not null check(length(company_id) between 1 and 240),
  company_name text not null check(length(btrim(company_name)) between 1 and 240),
  domain text not null check(length(domain) between 3 and 253 and domain ~ '^[a-z0-9][a-z0-9.-]*[a-z0-9]$'),
  primary key(tenant_id,company_id)
);
alter table sitefinder_authz.research_targets enable row level security;
revoke all on sitefinder_authz.research_targets from public,anon,authenticated,service_role;

-- Exact byte format of stableResearchTaskId, including UTF-8 and NUL separators.
create function sitefinder_authz.task_id(r uuid, c text) returns uuid
language sql immutable strict security invoker set search_path='' as $$
  with hash as (
    select substring(sha256(convert_to(r::text,'UTF8') || decode('00','hex') ||
      convert_to(c,'UTF8') || decode('00','hex') || convert_to('task','UTF8')) from 1 for 16) as h
  )
  select encode(set_byte(set_byte(h,6,(get_byte(h,6) & 15) | 64),8,(get_byte(h,8) & 63) | 128),'hex')::uuid
  from hash
$$;
revoke all on function sitefinder_authz.task_id(uuid,text) from public,anon,authenticated,service_role;

-- Private command boundary: never grant direct human table writes on runs,
-- tasks or candidates. Infer the actor from Auth and lock the membership for
-- the duration of the command. No dynamic SQL, HTTP or provider credentials.
create function sitefinder_authz.research_action(t uuid, op text, target uuid, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  r uuid;
  n int;
  companies jsonb;
  next_state text;
begin
  if not sitefinder_authz.active_account(actor) or t is null or target is null
    or target::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab]'
    or jsonb_typeof(payload) is distinct from 'object' then
    return null;
  end if;
  perform 1 from public.tenant_members where tenant_id=t and user_id=actor and role in ('admin','member')
    for share;
  if not found then return null; end if;

  if op='queue' then
    if payload - array['name','companies','sources','apolloMaxPeople','procurementDays'] <> '{}'
      or jsonb_typeof(payload->'name') is distinct from 'string'
      or length(btrim(payload->>'name')) not between 1 and 120
      or payload->'sources' is distinct from '{"website":true,"apollo":false,"companiesHouse":false,"procurement":false}'::jsonb
      or jsonb_typeof(payload->'companies') is distinct from 'array' then return null; end if;
    n := jsonb_array_length(payload->'companies');
    if n not between 1 and 25 then return null; end if;

    -- Require exact matches, including names; rebuild the stored configuration
    -- from canonical values. Duplicates cannot satisfy the distinct count.
    select jsonb_agg(jsonb_build_object('companyId',a.company_id,'domain',a.domain) order by x.pos)
      into companies
    from jsonb_array_elements(payload->'companies') with ordinality x(item,pos)
    join sitefinder_authz.research_targets a on a.tenant_id=t and a.company_id=x.item->>'companyId'
    where x.item=jsonb_build_object('companyId',a.company_id,'companyName',a.company_name,'domain',a.domain)
    having count(distinct a.company_id)=n;
    if companies is null then return null; end if;
    insert into public.research_runs(id,tenant_id,name,source,company_limit,configuration,created_by,updated_by)
    values(target,t,btrim(payload->>'name'),'file',n,jsonb_build_object(
      'companies',companies,'requestedSources',jsonb_build_array('website'),
      'apolloMaxPeople',1,'procurementDays',0,'requestedBy',actor,'requestVersion',1),actor,actor);
    insert into public.research_tasks(id,tenant_id,run_id,company_id,company_name,domain,created_by,updated_by)
    select sitefinder_authz.task_id(target,a.company_id),t,target,a.company_id,a.company_name,a.domain,actor,actor
    from jsonb_array_elements(payload->'companies') x(item)
    join sitefinder_authz.research_targets a on a.tenant_id=t and a.company_id=x.item->>'companyId'
      and a.domain=x.item->>'domain' and a.company_name=x.item->>'companyName';
    if (select count(*) from public.research_tasks where tenant_id=t and run_id=target)<>n then
      raise exception 'Research targets changed during queueing';
    end if;
    insert into public.research_events(tenant_id,run_id,sequence,event_type,message,created_by)
      values(t,target,0,'run','Approved website research queued.',actor);
    return jsonb_build_object('runId',target,'status','queued','companyCount',n);
  elsif op='control' and payload - 'status'='{}' then
    -- Resume an unclaimed pause back to queued. Stopping an unclaimed
    -- request cancels it immediately: there is no worker to acknowledge it.
    update public.research_runs set
      status=case when payload->>'status'='running' and started_at is null then 'queued'
                  when payload->>'status'='stopping' and started_at is null then 'cancelled'
                  else payload->>'status' end,
      completed_at=case when payload->>'status'='stopping' and started_at is null then now() else completed_at end,
      updated_by=actor,updated_at=now()
      where tenant_id=t and id=target and (
        (payload->>'status'='running' and status='paused') or
        (payload->>'status'='paused' and status in ('queued','running')) or
        (payload->>'status'='stopping' and status in ('queued','running','paused')))
      returning status into next_state;
    if found then return jsonb_build_object('status',next_state); end if;
  elsif op='review' and payload - 'decision'='{}'
    and payload->>'decision' in ('approved','rejected','investigate') then
    update public.research_candidates set review_status=payload->>'decision',reviewed_by=actor,
      reviewed_at=now(),updated_by=actor,updated_at=now()
      where tenant_id=t and id=target and review_status in ('pending','investigate')
      and (payload->>'decision'<>'approved' or (
        crm_comparison in ('pipedrive_only','missing_from_both') and email_status='public_email_found'
        and confidence>=0.65))
      returning id into r;
    if found then return jsonb_build_object('decision',payload->>'decision'); end if;
  end if;
  return null;
end $$;
revoke all on function sitefinder_authz.research_action(uuid,text,uuid,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function sitefinder_authz.research_action(uuid,text,uuid,jsonb) to authenticated;

create function public.workspace_research_action(t uuid, op text, target uuid, payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select sitefinder_authz.research_action(t,op,target,payload)
$$;
revoke all on function public.workspace_research_action(uuid,text,uuid,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.workspace_research_action(uuid,text,uuid,jsonb) to authenticated;
