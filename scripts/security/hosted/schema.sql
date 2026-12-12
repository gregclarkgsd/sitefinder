-- Dedicated empty staging project ONLY. Render with prepare.mjs.
-- No production jobs, Edge Functions, provider identities or imported rows.
do $$
begin
  if exists(select from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p','v','m','f'))
    or exists(select from auth.users) or exists(select from pg_extension where extname in ('pg_cron','pg_net'))
    or to_regnamespace('sitefinder_authz') is not null then
    raise exception 'Expected blank isolated staging';
  end if;
end $$;

-- MEMBERSHIP_BASELINE

-- ACCOUNT_CHECKS

create table public.ccs_projects (
  tenant_id uuid not null references public.tenants(id),
  project_id text not null,
  project_name text not null,
  source_data jsonb not null,
  detail_data jsonb not null,
  is_active boolean not null default true,
  site_start_date date,
  site_end_date date,
  site_closed boolean not null default false,
  primary key(tenant_id,project_id)
);
create table public.project_notes (
  tenant_id uuid not null,
  project_id text not null,
  project_name text not null,
  note text not null check(length(note)<=5000),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  primary key(tenant_id,project_id),
  foreign key(tenant_id,project_id) references public.ccs_projects(tenant_id,project_id)
);
create index notes_author on public.project_notes(updated_by);
alter table public.ccs_projects enable row level security;
alter table public.project_notes enable row level security;
revoke all on public.ccs_projects,public.project_notes from public,anon,authenticated,service_role;
revoke all on public.tenants,public.tenant_members from service_role;
revoke all on all functions in schema sitefinder_authz from public,anon,service_role;
grant select on public.ccs_projects,public.project_notes to authenticated;
create policy workspace_read on public.ccs_projects for select to authenticated
  using (sitefinder_authz.is_tenant_member(tenant_id));
create policy workspace_read on public.project_notes for select to authenticated
  using (sitefinder_authz.is_tenant_member(tenant_id));

-- NOTE_POLICY
