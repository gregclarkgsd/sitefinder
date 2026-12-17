-- Local disposable --view-rollback fixture only. Run via psql -1 with ON_ERROR_STOP.
-- The original table keeps its OID, constraints, trigger, rows and forced RLS.
-- The harness supplies the direction and independently checked snapshot digest.
\set legacy {legacy}
\if :legacy
  lock table public.workspace_personal_views in access exclusive mode nowait;
\else
  lock table sitefinder_authz.workspace_personal_views in access exclusive mode nowait;
\endif
lock table public.tenant_members, auth.users, auth.sessions in share mode nowait;
do $$ begin
  if current_database()<>'postgres' or inet_server_addr() is not null
     or not exists(select from pg_roles where rolname='sf_rest')
     or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
     or (select count(*) from public.tenants)<>2
     or (select count(*) from public.tenants where (id,slug) in
       (('20000000-0000-4000-8000-000000000001','alder-test'),
        ('20000000-0000-4000-8000-000000000002','birch-test')))<>2
     or (select count(*) from auth.users)<>5 or exists(select from auth.sessions)
     or exists(select from auth.users where email is null or
       email !~ '^sf-(alpha|beta|viewer|botone|bottwo)-[a-f0-9]+@example[.]test$')
     or (select count(*) from public.tenant_members)<>4
     then raise exception 'Expected idle local view fixture'; end if;
end $$;

\if :legacy
  alter table public.workspace_personal_views set schema sitefinder_authz;
  revoke insert(tenant_id,workspace_role,entries),update(entries)
    on sitefinder_authz.workspace_personal_views from authenticated;
\endif

do $$ begin
  if not exists(select from pg_class where oid='sitefinder_authz.workspace_personal_views'::regclass
       and relkind='r' and relrowsecurity and relforcerowsecurity)
     or has_any_column_privilege('authenticated','sitefinder_authz.workspace_personal_views','INSERT, UPDATE')
     or has_table_privilege('authenticated','sitefinder_authz.workspace_personal_views','DELETE')
     or (select count(*) from sitefinder_authz.workspace_personal_views)<>3
     or (select encode(sha256(convert_to(jsonb_agg(to_jsonb(s) order by tenant_id,user_id,workspace_role)::text,
          'UTF8')),'hex') from (
          select v.tenant_id,v.user_id,v.workspace_role,m.created_at as joined,v.revision,v.entries
          from sitefinder_authz.workspace_personal_views v join public.tenant_members m using(tenant_id,user_id)
          where m.role=v.workspace_role and sitefinder_authz.active_account(m.user_id) and isfinite(m.created_at)
        ) s) is distinct from '{receipt}'
     then raise exception 'View fallback source changed'; end if;
end $$;

\if :legacy
  -- Recalculate dates at each read. A temporary revision cannot authorise a
  -- later edit of the underlying list. Retain unknown fields for rejection.
  create view public.workspace_personal_views with (security_invoker=true,security_barrier=true) as
    select v.tenant_id,v.user_id,v.workspace_role,gen_random_uuid() as revision,
      coalesce((select jsonb_agg(
        case when period in ('yesterday','last_week','7','30','90')
          and f->>'since'='' and f->>'untilSeen'='' then
          jsonb_set(item,'{filters}',(f-'rolling')||jsonb_build_object(
            'since',case period when 'yesterday' then d-1 when 'last_week' then monday-7
              else d-(period::integer-1) end,
            'untilSeen',case period when 'yesterday' then d-1 when 'last_week' then monday-1 else d end))
        else item end order by pos)
        from jsonb_array_elements(v.entries) with ordinality as j(item,pos)
        cross join lateral (select item->'filters' as f,item#>>'{filters,rolling}' as period) a
      ),'[]'::jsonb) as entries
    from sitefinder_authz.workspace_personal_views v
    cross join (select (statement_timestamp() at time zone 'Europe/London')::date as d) clock
    cross join lateral (select d-extract(isodow from d)::integer+1 as monday) week_start;
  revoke all on public.workspace_personal_views from public, anon, authenticated, service_role;
  grant select on public.workspace_personal_views to authenticated;
  -- A non-updatable view can fail before the permission check, which
  -- older clients report as an outage. Ensure denial even if grants drift.
  create function sitefinder_authz.deny_fallback_view_edit() returns trigger
    language plpgsql security invoker set search_path='' as $$
    begin
      raise insufficient_privilege using message='Private views are read-only during fallback';
    end $$;
  revoke all on function sitefinder_authz.deny_fallback_view_edit() from public,anon,authenticated,service_role;
  create trigger read_only_views instead of insert or update or delete on public.workspace_personal_views
    for each row execute function sitefinder_authz.deny_fallback_view_edit();
\else
  drop view public.workspace_personal_views;
  drop function sitefinder_authz.deny_fallback_view_edit();
  alter table sitefinder_authz.workspace_personal_views set schema public;
  grant insert(tenant_id,workspace_role,entries),update(entries)
    on public.workspace_personal_views to authenticated;
\endif
