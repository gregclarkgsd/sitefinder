-- Offline legacy-to-workspace transfer test. No external dump or files.
-- Real legacy schema first, then roll back the fixture and copy across a
-- synthetic snapshot in memory. Never relax workspace.sql's empty-DB guard.
\set ON_ERROR_STOP 1
begin;
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from auth.users)
    or exists(select from public.tenants) or exists(select from public.ccs_projects)
    or exists(select from public.project_notes) or exists(select from public.outreach_leads)
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    then raise exception 'Use the empty offline restore only'; end if;
end $$;
savepoint legacy;
insert into auth.users(id,email_confirmed_at) values
  ('10000000-0000-4000-8000-000000000001',now()),('10000000-0000-4000-8000-000000000002',now());
insert into public.ccs_projects(project_id,project_name,payload_hash,discovered_after_baseline)
  select p,p,'fixture',false from unnest(array['one','two','unknown','conflicting','unverified','wrong-actor']) p;
insert into public.project_notes(project_id,project_name,note,updated_by)
  select p,p,'private note '||p,('10000000-0000-4000-8000-00000000000'||n)::uuid
  from (values ('one',1),('two',2),('unknown',1),('conflicting',2),('unverified',2),
    ('wrong-actor',2),('orphan',1)) f(p,n);
insert into public.outreach_leads(project_id,project_name,recipient_email,status)
  values('one','one','nobody@example.test','queued');
select (select jsonb_agg(to_jsonb(p)) from public.ccs_projects p) as projects,
  (select jsonb_agg(to_jsonb(n)) from public.project_notes n) as notes,
  (select jsonb_agg(to_jsonb(l)) from public.outreach_leads l) as leads
\gset legacy_
rollback to legacy;
\ir workspace.sql
\ir identity.sql
\ir research-actions.sql
\ir research.sql
\ir integrations.sql
\ir handoffs.sql
insert into auth.users(id,email_confirmed_at) values
  ('10000000-0000-4000-8000-000000000001',now()),('10000000-0000-4000-8000-000000000002',now());
insert into public.tenants(id,name,slug) values
  ('20000000-0000-4000-8000-000000000001','Alpha','alpha'),
  ('20000000-0000-4000-8000-000000000002','Beta','beta');
insert into public.tenant_members(tenant_id,user_id,role)
  select id,replace(id::text,'20000000-','10000000-')::uuid,'admin' from public.tenants;

-- Project ownership requires explicit operator decisions, never inference
-- from the people in a note, email domains or a tenant default.
create temp table decisions(project_id text,tenant_id uuid,reviewed boolean) on commit drop;
insert into decisions
  select p,t.id,reviewed from (values ('one','alpha',true),('two','beta',true),
    ('conflicting','alpha',true),('conflicting','beta',true),('unverified','beta',false),
    ('wrong-actor','alpha',true),('orphan','alpha',true)) f(p,slug,reviewed) join public.tenants t using(slug);
create temp table transfer (
  kind text not null, source_id text not null, payload jsonb not null,
  ownership uuid, hold text, primary key(kind,source_id)
) on commit drop;
revoke all on transfer,decisions from public,anon,authenticated,service_role;
insert into transfer(kind,source_id,payload)
  select 'project',p->>'project_id',p from jsonb_array_elements(:'legacy_projects'::jsonb) p union all
  select 'note',n->>'project_id',n from jsonb_array_elements(:'legacy_notes'::jsonb) n union all
  select 'lead',l->>'id',l from jsonb_array_elements(:'legacy_leads'::jsonb) l;

savepoint transfer_start;
update transfer x set ownership=d.owner from (
  select project_id,(array_agg(tenant_id))[1] as owner from decisions
  group by project_id having count(*)=1 and bool_and(reviewed is true)
) d where x.kind='project' and x.source_id=d.project_id;
update transfer set hold='no single reviewed owner' where kind='project' and ownership is null;
-- Hold a whole project if a historical note has an unrelated author.
update transfer p set hold='actor mismatch',ownership=null where p.kind='project' and p.ownership is not null
  and exists(select from transfer n where n.kind='note' and n.source_id=p.source_id
    and not exists(select from public.tenant_members m where m.tenant_id=p.ownership
      and m.user_id=(n.payload->>'updated_by')::uuid));
update transfer n set ownership=p.ownership from transfer p
  where n.kind='note' and p.kind='project' and p.source_id=n.source_id;
update transfer set hold='unresolved parent' where kind='note' and ownership is null;
update transfer set hold='outreach requires fresh review' where kind='lead';

insert into public.ccs_projects
  select (jsonb_populate_record(null::public.ccs_projects,payload||jsonb_build_object('tenant_id',ownership))).*
  from transfer where kind='project' and ownership is not null and hold is null;
insert into public.project_notes
  select (jsonb_populate_record(null::public.project_notes,payload||jsonb_build_object('tenant_id',ownership))).*
  from transfer where kind='note' and ownership is not null and hold is null;

do $$ begin
  if exists(select from transfer where (ownership is null)=(hold is null))
    or (select count(*) from transfer where hold is not null)<>10
    or (select count(*) from transfer where hold='actor mismatch')<>1
    or (select count(*) from public.ccs_projects)<>2
    or (select count(*) from public.project_notes)<>2
    or exists(select from public.outreach_leads)
    or exists(select from sitefinder_authz.handoffs)
    then raise exception 'Incomplete quarantine or outreach reactivated'; end if;
  if exists(
    (select kind,ownership,payload from transfer where hold is null)
    except all
    (select 'project',tenant_id,to_jsonb(p)-'tenant_id' from public.ccs_projects p union all
     select 'note',tenant_id,to_jsonb(n)-'tenant_id' from public.project_notes n))
    then raise exception 'Transfer changed source contents'; end if;
end $$;
set local role authenticated;
do $$ declare i int; expected text;
begin
  for i in 1..2 loop
    perform set_config('request.jwt.claims',jsonb_build_object('sub','10000000-0000-4000-8000-00000000000'||i)::text,true);
    expected:=case i when 1 then 'one' else 'two' end;
    if (select array_agg(project_id) from public.ccs_projects) is distinct from array[expected]
      or (select array_agg(project_id) from public.project_notes) is distinct from array[expected]
      or exists(select from public.outreach_leads) or has_table_privilege('pg_temp.transfer','SELECT')
      then raise exception 'Transfer visibility failed'; end if;
  end loop;
end $$;
reset role;
rollback to transfer_start;
do $$ begin
  if exists(select from public.ccs_projects) or exists(select from public.project_notes)
    or (select count(*) from transfer where hold is null and ownership is null)<>14
    then raise exception 'Transfer rollback failed'; end if;
end $$;
rollback;
