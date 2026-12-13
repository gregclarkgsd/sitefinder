-- Offline legacy-to-workspace transfer test. No external dump or files.
-- Real legacy schema first, then roll back the fixture and copy across a
-- synthetic snapshot in memory. Never relax workspace.sql's empty-DB guard.
\set ON_ERROR_STOP 1
begin;
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from auth.users)
    or exists(select from public.tenants) or exists(select from public.ccs_projects)
    or exists(select from public.saved_projects) or exists(select from public.project_tasks)
    or exists(select from public.outreach_communications) or exists(select from public.outreach_suppressions)
    or exists(select from public.lead_tracking) or exists(select from public.project_notes) or exists(select from public.outreach_leads)
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    then raise exception 'Use the empty offline restore only'; end if;
end $$;
savepoint legacy;
insert into auth.users(id,email_confirmed_at) values
  ('10000000-0000-4000-8000-000000000001',now()),('10000000-0000-4000-8000-000000000002',now());
insert into public.ccs_projects(project_id,project_name,payload_hash,discovered_after_baseline)
  select p,p,'fixture',false from unnest(array['one','two','unknown','conflicting','unverified','wrong-actor',
    'wrong-task','wrong-assignee','no-rights','mail-pending','wrong-caller','mail-only','unknown-caller','optout-pending']) p;
update public.ccs_projects set marker_email=' Mixed@Example.Test ' where project_id='optout-pending';
insert into public.ccs_projects(project_id,project_name,payload_hash,discovered_after_baseline)
  select p,p,'fixture',false from unnest(array['42','site42','43','site44','45','46','47','48','49']) p;
update public.ccs_projects set source_data='{"hidden":"synthetic"}' where project_id='45';
update public.ccs_projects set detail_data='{"private":"fixture"}' where project_id='46';
update public.ccs_projects set detail_error='synthetic upstream error' where project_id='47';
insert into public.ccs_project_enrichment(project_id) values ('48');
insert into public.attio_sync_links(project_id,entity_type,source_key,attio_object_slug)
  values ('49','project','fixture','projects');
insert into public.outreach_suppressions(email,reason,created_by)
  select p||'@example.test','test opt-out',('10000000-0000-4000-8000-00000000000'||actor)::uuid
  from (values ('one',1),('two',null),('mixed',null),('no-owner',1),('wrong',2),('no-permission',1)) f(p,actor);
insert into public.project_notes(project_id,project_name,note,updated_by)
  select p,p,'private note '||p,('10000000-0000-4000-8000-00000000000'||n)::uuid
  from (values ('one',1),('two',2),('unknown',1),('conflicting',2),('unverified',2),
    ('wrong-actor',2),('orphan',1),('site43',1),('45',1)) f(p,n);
insert into public.saved_projects(project_id,project_name,saved_by)
  select project_id,project_name,updated_by from public.project_notes where project_id in ('one','two');
insert into public.project_tasks(project_id,project_name,title,created_by,updated_by,assigned_email,due_date)
  select p,p,'Confirm package buyer',saved_by,saved_by,assignee,date '2027-01-18'
  from (values ('one','one','one@example.test'),('two','two','two@example.test'),
    ('wrong-task','one','two@example.test')) f(p,actor,assignee) join public.saved_projects on actor=project_id;
insert into public.lead_tracking(project_id,stage,assigned_to,assigned_email,next_action,next_action_at,updated_by)
  select p,stage,saved_by,assignee,'Chase quote',timestamptz '2027-01-18 10:00+00',saved_by
  from (values ('one','one','one@example.test','contacted'),('two','two','two@example.test','quoting'),
    ('wrong-assignee','two','one@example.test','reviewing')) f(p,actor,assignee,stage)
  join public.saved_projects on actor=project_id;
insert into public.outreach_leads(project_id,project_name,recipient_email,status)
  values('mail-pending','mail-pending','nobody@example.test','queued');
insert into public.outreach_reply_outcomes(outreach_lead_id,project_id,provider_message_id,outcome,confidence,evidence)
  select id,project_id,'fixture','manual_review',0,'synthetic' from public.outreach_leads;
insert into public.outreach_communications(project_id,direction,channel,status,created_by,occurred_at,body)
  select p,'internal',channel,'logged',('10000000-0000-4000-8000-00000000000'||actor)::uuid,
    now()-interval '1 day', 'synthetic history '||p
  from (values ('one',1,'phone'),('two',2,'phone'),('wrong-caller',2,'phone'),
    ('mail-only',1,'email'),('unknown-caller',null,'phone'),(null,1,'phone')) f(p,actor,channel);
select (select jsonb_agg(to_jsonb(p)) from public.ccs_projects p) as projects,
  (select jsonb_agg(to_jsonb(n)) from public.project_notes n) as notes,
  (select jsonb_agg(to_jsonb(s)) from public.saved_projects s) as saves,
  (select jsonb_agg(to_jsonb(t)) from public.project_tasks t) as tasks,
  (select jsonb_agg(to_jsonb(h)) from public.lead_tracking h) as tracking,
  (select jsonb_agg(to_jsonb(c)) from public.outreach_communications c) as communications,
  (select jsonb_agg(to_jsonb(s)) from public.outreach_suppressions s) as suppressions,
  (select jsonb_agg(jsonb_build_object('project_id',project_id,'id',id)) from public.outreach_leads) as leads,
  (select jsonb_agg(jsonb_build_object('project_id',project_id)) from public.ccs_project_enrichment) as enrichment,
  (select jsonb_agg(jsonb_build_object('project_id',project_id,'id',id)) from public.attio_sync_links) as links,
  (select jsonb_agg(jsonb_build_object('project_id',project_id,'id',id)) from public.outreach_reply_outcomes) as replies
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
update auth.users set email=case right(id::text,1) when '1' then 'one@example.test' else 'two@example.test' end;
insert into public.tenants(id,name,slug) values
  ('20000000-0000-4000-8000-000000000001','Alpha','alpha'),
  ('20000000-0000-4000-8000-000000000002','Beta','beta');
insert into public.tenant_members(tenant_id,user_id,role)
  select id,replace(id::text,'20000000-','10000000-')::uuid,'admin' from public.tenants;

-- Project ownership requires explicit operator decisions, never inference
-- from the people in a note, email domains or a tenant default.
create temp table decisions(project_id text,tenant_id uuid,reviewed boolean,source_allowed boolean) on commit drop;
insert into decisions
  select p,t.id,reviewed,p<>'no-rights' from (values ('one','alpha',true),('two','beta',true),
    ('conflicting','alpha',true),('conflicting','beta',true),('unverified','beta',false),
    ('wrong-actor','alpha',true),('orphan','alpha',true),('no-rights','alpha',true),
    ('wrong-caller','alpha',true),('mail-only','alpha',true),('unknown-caller','beta',true),
    ('optout-pending','alpha',true),
    ('42','alpha',true),('site42','beta',true),('43','alpha',true),
    ('site44','beta',true),('44','alpha',true),('45','alpha',true),
    ('46','beta',true),('47','alpha',true),('48','alpha',true),('49','beta',true),
    ('wrong-assignee','beta',true),('wrong-task','alpha',true),('mail-pending','alpha',true)) f(p,slug,reviewed) join public.tenants t using(slug);
create temp table transfer (
  kind text not null, source_id text not null, payload jsonb not null,
  project_id text generated always as (payload->>'project_id') stored,
  ownership uuid, hold text, primary key(kind,source_id)
) on commit drop;
create index on transfer(project_id);
create temp table suppression_decisions(source_id text,tenant_id uuid,reviewed boolean,source_allowed boolean) on commit drop;
revoke all on suppression_decisions from public,anon,authenticated,service_role;
insert into suppression_decisions
  select s->>'id',t.id,true,p<>'no-permission'
  from jsonb_array_elements(:'legacy_suppressions'::jsonb) s
  join (values ('one','alpha'),('two','beta'),('mixed','alpha'),('mixed','beta'),
       ('wrong','alpha'),('no-permission','alpha')) f(p,slug) on s->>'email'=p||'@example.test'
  join public.tenants t using(slug);
revoke all on transfer,decisions from public,anon,authenticated,service_role;
insert into transfer(kind,source_id,payload)
  select 'project',p->>'project_id',p from jsonb_array_elements(:'legacy_projects'::jsonb) p union all
  select 'note',n->>'project_id',n from jsonb_array_elements(:'legacy_notes'::jsonb) n union all
  select 'save',s->>'project_id',s from jsonb_array_elements(:'legacy_saves'::jsonb) s union all
  select 'task',t->>'id',t from jsonb_array_elements(:'legacy_tasks'::jsonb) t union all
  select 'tracking',h->>'project_id',h from jsonb_array_elements(:'legacy_tracking'::jsonb) h union all
  select 'communication',c->>'id',c from jsonb_array_elements(:'legacy_communications'::jsonb) c union all
  select 'suppression',s->>'id',s from jsonb_array_elements(:'legacy_suppressions'::jsonb) s union all
  select 'lead',l->>'id',l from jsonb_array_elements(:'legacy_leads'::jsonb) l;
-- Only opaque references, never enrichment evidence or CRM record data.
insert into transfer(kind,source_id,payload)
  select 'enrichment',e->>'project_id',e from jsonb_array_elements(:'legacy_enrichment'::jsonb) e union all
  select 'link',l->>'id',l from jsonb_array_elements(:'legacy_links'::jsonb) l union all
  select 'reply',r->>'id',r from jsonb_array_elements(:'legacy_replies'::jsonb) r;

savepoint transfer_start;
\ir transfer.sql
select kind,count(*) as inputs,count(ownership) as restored,count(hold) as held
from transfer group by rollup(kind) order by kind;
do $$ begin
  if exists(select from transfer where (ownership is null)=(hold is null))
    or (select count(*) from transfer where hold is not null)<>42
    or (select count(*) from transfer where hold='requires separate review')<>4
    or (select count(*) from transfer where hold='ambiguous project key')<>4
    or (select count(*) from transfer where hold='raw source pending')<>3
    or (select count(*) from transfer where hold='suppression review required')<>4
    or (select count(*) from transfer where hold='unresolved opt-out')<>1
    or (select count(*) from transfer where hold='actor mismatch')<>5
    or (select count(*) from transfer where hold='communication review required')<>2
    or (select count(*) from transfer where hold='source rights not confirmed')<>1
    or (select count(*) from transfer where hold='dependent history pending')<>4
    or exists(select from public.ccs_project_enrichment)
    or exists(select from public.attio_sync_links)
    or exists(select from public.outreach_reply_outcomes)
    or exists(select from public.outreach_leads)
    or exists(select from sitefinder_authz.handoffs)
    then raise exception 'Incomplete quarantine or outreach reactivated'; end if;
  if exists(
    with expected as (select kind,ownership,payload from transfer where hold is null),
    actual as (
      select 'project',tenant_id,to_jsonb(p)-'tenant_id' from public.ccs_projects p union all
      select 'note',tenant_id,to_jsonb(n)-'tenant_id' from public.project_notes n union all
      select 'save',tenant_id,to_jsonb(s)-'tenant_id' from public.saved_projects s union all
      select 'task',tenant_id,to_jsonb(t)-'tenant_id' from public.project_tasks t union all
      select 'communication',tenant_id,to_jsonb(c)-'tenant_id' from public.outreach_communications c union all
      select 'suppression',tenant_id,to_jsonb(s)-'tenant_id' from public.outreach_suppressions s union all
      select 'tracking',tenant_id,to_jsonb(h)-'tenant_id' from public.lead_tracking h
    )
    (table expected except all table actual) union all (table actual except all table expected))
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
      or (select array_agg(project_id) from public.saved_projects) is distinct from array[expected]
      or (select array_agg(project_id) from public.project_tasks) is distinct from array[expected]
      or (select array_agg(project_id) from public.lead_tracking) is distinct from array[expected]
      or (select array_agg(project_id) from public.outreach_communications) is distinct from array[expected]
      or (select array_agg(email) from public.outreach_suppressions) is distinct from array[expected||'@example.test']
      or has_table_privilege('pg_temp.suppression_decisions','SELECT')
      or exists(select from public.outreach_leads) or has_table_privilege('pg_temp.transfer','SELECT')
      then raise exception 'Transfer visibility failed'; end if;
  end loop;
end $$;
reset role;
rollback to transfer_start;
do $$ begin
  if exists(select from public.ccs_projects) or exists(select from public.project_notes)
    or exists(select from public.lead_tracking) or exists(select from public.project_tasks)
    or exists(select from public.saved_projects)
    or exists(select from public.outreach_communications)
    or exists(select from public.outreach_suppressions)
    or (select count(*) from transfer where hold is null and ownership is null)<>56
    then raise exception 'Transfer rollback failed'; end if;
end $$;
rollback;
