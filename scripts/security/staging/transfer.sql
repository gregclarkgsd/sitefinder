-- Offline rehearsal inside transfer-test.sql's transaction. No external inputs.
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from public.ccs_projects)
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    or exists(select from pg_temp.transfer where ownership is not null or hold is not null)
    then raise exception 'Requires isolated blank restore and fresh batch'; end if;
end $$;

-- Ownership and permission to use the source are separate decisions.
with reviewed as (
  select project_id,(array_agg(tenant_id))[1] as owner,bool_and(source_allowed is true) as allowed
  from pg_temp.decisions group by project_id having count(*)=1 and bool_and(reviewed is true)
)
update pg_temp.transfer x set ownership=case when d.allowed then d.owner end,
  hold=case when not d.allowed then 'source rights not confirmed' end
from reviewed d join public.tenants t on t.id=d.owner
where x.kind='project' and x.source_id=d.project_id;
update pg_temp.transfer set hold='no single reviewed owner'
where kind='project' and ownership is null and hold is null;

-- A missing mail history must never look like a fresh opportunity. Do not
-- partially restore a project when any dependent row is unsafe or unsupported.
update pg_temp.transfer set hold='requires separate review'
where kind not in ('project','note','save','task','tracking');
update pg_temp.transfer p set hold='dependent history pending',ownership=null
where p.kind='project' and p.ownership is not null and exists(
  select from pg_temp.transfer c where c.project_id=p.source_id and c.hold is not null
);

-- Actors can veto a decision, not establish ownership. Match the entire
-- address (uniquely), never just its domain. A supplied ID must also agree.
with members as materialized (
  select m.tenant_id, u.id::text as actor, lower(btrim(u.email)) as email
  from public.tenant_members m join auth.users u on u.id=m.user_id
  where sitefinder_authz.active_account(u.id)
), children as (
  select p.ownership,c.project_id,c.payload->>'assigned_email' as email,
    c.payload->>'assigned_to' as assignee,
    case c.kind
      when 'save' then array[c.payload->>'saved_by']
      when 'task' then array[c.payload->>'created_by',c.payload->>'updated_by']
      else array[c.payload->>'updated_by'] end as authors
  from pg_temp.transfer c join pg_temp.transfer p on p.source_id=c.project_id and p.kind='project'
  where p.ownership is not null and c.kind in ('note','save','task','tracking')
), invalid as (
  select c.project_id from children c where
    exists(select from unnest(c.authors) a where not exists(
      select from members m where m.tenant_id=c.ownership and m.actor=a))
    or (c.assignee is not null and not exists(
      select from members m where m.tenant_id=c.ownership and m.actor=c.assignee))
    or (c.email is not null and (btrim(c.email)='' or not (
      select count(*)=1 and bool_and(c.assignee is null or m.actor=c.assignee)
      from members m where m.tenant_id=c.ownership and m.email=lower(btrim(c.email)))))
)
update pg_temp.transfer set hold='actor mismatch',ownership=null
where kind='project' and source_id in (select project_id from invalid);

update pg_temp.transfer c set ownership=p.ownership from pg_temp.transfer p
where c.kind<>'project' and c.hold is null and p.kind='project' and p.source_id=c.project_id;
update pg_temp.transfer set hold='unresolved parent' where hold is null and ownership is null;

-- Static allowlist. Never copy credentials, mail queues, jobs or triggers.
do $$ declare k text; target text;
begin
  for k,target in select kind,table_name from (values
    (1,'project','ccs_projects'),(2,'note','project_notes'),(3,'save','saved_projects'),
    (4,'task','project_tasks'),(5,'tracking','lead_tracking')
  ) as map(pos,kind,table_name) order by pos loop
    execute format('insert into public.%1$I
      select (jsonb_populate_record(null::public.%1$I,payload||jsonb_build_object(''tenant_id'',ownership))).*
      from pg_temp.transfer where kind=$1 and ownership is not null and hold is null',target) using k;
  end loop;
end $$;
