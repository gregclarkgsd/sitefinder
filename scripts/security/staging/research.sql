-- Offline overlay. Each short-lived Auth session belongs to one dedicated
-- worker principal, never a human account or service_role.
do $$
begin
  if current_database() not in ('sf_ci','sf_restore','sf_stage') or inet_server_addr() is not null
    or current_setting('listen_addresses') <> '' or exists(select from auth.users)
    then raise exception 'Empty offline staging only'; end if;
end $$;

create table public.research_workers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tenant_id uuid not null unique references public.tenants(id) on delete cascade,
  binding_id uuid not null default gen_random_uuid() unique,
  expires_at timestamptz not null constraint worker_expiry_finite check(isfinite(expires_at))
);
alter table public.research_workers enable row level security;
revoke all on public.research_workers from public,anon,authenticated,service_role;
grant select on public.research_workers to authenticated;
create policy own_binding on public.research_workers for select to authenticated
  using (user_id = (select auth.uid()) and expires_at > now() and (select sitefinder_authz.active_caller()));

-- A primary key makes concurrent enrolment as both worker and human impossible.
-- Identities are not recycled on revocation. Only the offline operator provisions.
create table sitefinder_authz.principals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kind text not null check (kind in ('member','worker','handoff','inbound')),
  unique (user_id,kind)
);
revoke all on sitefinder_authz.principals from public,anon,authenticated,service_role;
alter table public.tenant_members
  add column principal_kind text generated always as ('member'::text) stored,
  add foreign key(user_id,principal_kind) references sitefinder_authz.principals(user_id,kind);
alter table public.research_workers
  add column principal_kind text generated always as ('worker'::text) stored,
  add foreign key(user_id,principal_kind) references sitefinder_authz.principals(user_id,kind);

create function sitefinder_authz.register_principal() returns trigger
language plpgsql set search_path='' as $$
begin
  insert into sitefinder_authz.principals values(new.user_id,tg_argv[0])
    on conflict(user_id) do nothing;
  return new;
end $$;
revoke all on function sitefinder_authz.register_principal() from public,anon,authenticated,service_role;
create trigger register_member before insert on public.tenant_members
  for each row execute function sitefinder_authz.register_principal('member');
create trigger register_worker before insert on public.research_workers
  for each row execute function sitefinder_authz.register_principal('worker');

-- Only an existing queue can be consumed. Workers cannot set the actual
-- target companies, approval state, actor, or tenant.
grant update(status,failure_message,started_at,completed_at,companies_checked,
  pages_inspected,people_found,updated_by,updated_at) on public.research_runs to authenticated;
grant update(status,progress,page_count,contacts_found,current_url,page_title,
  "current_role",last_error,started_at,completed_at,updated_by,updated_at)
  on public.research_tasks to authenticated;
grant insert(tenant_id,run_id,task_id,sequence,event_type,message,source_url,created_at)
  on public.research_events to authenticated;
grant insert(tenant_id,id,run_id,task_id,external_candidate_id,company_id,name,job_title,
  role_category,source_kind,source_url,evidence_excerpt,crm_comparison,email_status,confidence,updated_at)
  on public.research_candidates to authenticated;

alter table public.research_runs add column worker_binding uuid;
create index research_queue_by_tenant on public.research_runs(tenant_id,status,created_at,id);
-- Binding IDs are retained on the run after revocation. Replacement workers
-- must not take over a prior worker's in-flight or final results.
create function sitefinder_authz.worker_eligible(t uuid, r uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select from public.research_runs j
    join public.research_workers w on w.tenant_id=j.tenant_id and w.user_id=auth.uid() and w.expires_at>now()
    join public.tenant_members m on m.tenant_id=j.tenant_id and m.user_id=j.created_by and m.role in ('admin','member')
    where sitefinder_authz.active_account(w.user_id) and sitefinder_authz.active_account(m.user_id)
      and j.tenant_id=t and j.id=r and j.source='file' and j.configuration->'requestedSources'='["website"]'::jsonb
      and j.configuration->>'requestedBy'=m.user_id::text
      and (j.worker_binding=w.binding_id or (j.worker_binding is null and j.status='queued'))
      and j.company_limit=(select count(*) from public.research_tasks task
        join sitefinder_authz.research_targets a on a.tenant_id=t and a.company_id=task.company_id
          and a.domain=task.domain and a.company_name=task.company_name
        where task.tenant_id=t and task.run_id=r)
  )
$$;
revoke all on function sitefinder_authz.worker_eligible(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function sitefinder_authz.worker_eligible(uuid,uuid) to authenticated;

create policy worker_runs on public.research_runs for select to authenticated
  using (tenant_id = (select tenant_id from public.research_workers)
    and sitefinder_authz.worker_eligible(tenant_id,id));
create policy worker_tasks on public.research_tasks for select to authenticated
  using (tenant_id = (select tenant_id from public.research_workers)
    and sitefinder_authz.worker_eligible(tenant_id,run_id));
create policy worker_progress on public.research_runs for update to authenticated
  using (tenant_id = (select tenant_id from public.research_workers)
    and sitefinder_authz.worker_eligible(tenant_id,id)
    and status in ('queued','running','paused','stopping'))
  with check (tenant_id = (select tenant_id from public.research_workers)
    and worker_binding=(select binding_id from public.research_workers)
    and updated_by is null and status in ('running','failed','completed','cancelled'));

create function sitefinder_authz.check_worker_transition() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.status='queued' and new.status not in ('failed','running')
    or old.status in ('paused','stopping') and new.status not in ('failed','cancelled') then
    raise exception 'Invalid worker transition' using errcode='23514';
  end if;
  if old.status='queued' then
    select binding_id into strict new.worker_binding from public.research_workers where tenant_id=old.tenant_id;
    if new.status='running' then new.started_at:=now(); end if;
  elsif new.started_at is distinct from old.started_at then
    raise exception 'Worker claim time is immutable' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function sitefinder_authz.check_worker_transition() from public,anon,authenticated,service_role;
create trigger check_worker_transition before update on public.research_runs
  for each row when (current_user='authenticated')
  execute function sitefinder_authz.check_worker_transition();

create function sitefinder_authz.active_research(t uuid, r uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select from public.research_runs where tenant_id=t and id=r
    and status='running' and tenant_id=(select tenant_id from public.research_workers))
$$;
revoke all on function sitefinder_authz.active_research(uuid,uuid) from public,anon,service_role;
grant execute on function sitefinder_authz.active_research(uuid,uuid) to authenticated;
create policy worker_tasks_progress on public.research_tasks for update to authenticated
  using (sitefinder_authz.active_research(tenant_id,run_id))
  with check (sitefinder_authz.active_research(tenant_id,run_id) and updated_by is null);
create policy worker_events on public.research_events for insert to authenticated
  with check (sitefinder_authz.active_research(tenant_id,run_id));
create policy worker_candidates on public.research_candidates for insert to authenticated
  with check (sitefinder_authz.active_research(tenant_id,run_id)
    and exists(select from public.research_tasks t where t.id=research_candidates.task_id
      and t.company_id=research_candidates.company_id and t.run_id=research_candidates.run_id
      and t.tenant_id=research_candidates.tenant_id));
