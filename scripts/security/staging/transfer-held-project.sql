-- The second project and all dependants stay private, the first remains usable.
create temp table split_projects on commit drop as
  select :'legacy_first_project'::text as kept, :'legacy_second_project'::text as withheld,
    :'expected_hold'::text as reason;
revoke all on split_projects from public,anon,authenticated,service_role;
do $$
declare actor uuid; team uuid; slug_name text; expected text; other_email text;
begin
  if (select count(*) from pg_temp.transfer where hold is not null)<>62
    or (select count(*) from pg_temp.transfer,pg_temp.split_projects where project_id=withheld)<>6
    or (select count(*) from public.ccs_projects)<>1
    or (select count(*) from public.outreach_suppressions)<>2
    or (select count(*) from public.tenant_members)<>2
    or not exists(select from pg_temp.transfer,pg_temp.split_projects
      where kind='project' and project_id=withheld and ownership is null and hold=reason)
    or exists(select from pg_temp.transfer,pg_temp.split_projects
      where project_id=withheld and (ownership is not null or hold is null))
    or exists(select from public.outreach_leads) or exists(select from sitefinder_authz.handoffs)
    then raise exception 'Buyer history mismatch: % holds, % restored projects, disputed reason %',
      (select count(*) from pg_temp.transfer where hold is not null),
      (select count(*) from public.ccs_projects),
      (select hold from pg_temp.transfer,pg_temp.split_projects where kind='project' and project_id=withheld);
  end if;
  select kept into strict expected from pg_temp.split_projects;
  for actor,team,slug_name in select m.user_id,t.id,t.slug from public.tenant_members m
    join public.tenants t on t.id=m.tenant_id loop
    select email into strict other_email from public.outreach_suppressions where tenant_id<>team;
    set local role authenticated;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
    if auth.uid() is distinct from actor or
      (select array_agg(tenant_id) from public.outreach_suppressions) is distinct from array[team]
      or exists(select from public.outreach_suppressions where email=other_email)
      or (slug_name='alpha' and not exists(select from public.ccs_projects p
        join public.outreach_suppressions s on s.email=p.marker_email where p.project_id=expected))
      or (slug_name='beta' and (exists(select from public.ccs_projects)
        or exists(select from public.project_tasks) or exists(select from public.lead_tracking)
        or exists(select from public.project_notes) or exists(select from public.saved_projects)
        or exists(select from public.outreach_communications)))
      then raise exception 'Opt-out ownership or project visibility mismatch'; end if;
    reset role;
  end loop;
end $$;
