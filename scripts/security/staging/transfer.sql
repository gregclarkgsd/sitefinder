-- Offline rehearsal inside transfer-test.sql's transaction. No external inputs.
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from public.ccs_projects)
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    or exists(select from public.outreach_communications)
    or exists(select from public.outreach_leads)
    or exists(select from public.outreach_suppressions)
    or exists(select from pg_temp.transfer where jsonb_typeof(payload)<>'object' or payload ? 'tenant_id'
        or (kind in ('lead','link','reply','enrichment') and payload - 'project_id' - 'id' <> '{}'::jsonb)
        or btrim(project_id)='' or btrim(source_id)=''
        or source_id is distinct from (case when kind in ('task','lead','communication','suppression','link','reply')
          then payload->>'id' else project_id end))
    or exists(select from pg_temp.transfer where ownership is not null or hold is not null
      or (kind='lead')<>(lead_optout is not null)
      or (kind='project')<>(marker_optout is not null)
      or (kind='project')<>(buyer_history is not null)
      or (kind='project')<>(ambiguous_key is not null)
      or (kind in ('project','note','save','task','tracking','suppression'))<>(invalid_history is not null)
      or (kind='communication')<>(invalid_call is not null))
    then raise exception 'Requires isolated blank restore and fresh batch'; end if;
end $$;

-- Ownership and permission to use the source are separate decisions.
with reviewed as (
  select project_id,(array_agg(tenant_id))[1] as owner,bool_and(source_allowed is true) as allowed
  from pg_temp.decisions group by project_id
  having count(*)=1 and count(tenant_id)=1 and bool_and(reviewed is true)
)
update pg_temp.transfer x set ownership=case when d.allowed then d.owner end,
  hold=case when not d.allowed then 'source rights not confirmed' end
from reviewed d join public.tenants t on t.id=d.owner
where x.kind='project' and x.source_id=d.project_id;
update pg_temp.transfer set hold='no single reviewed owner'
where kind='project' and ownership is null and hold is null;

-- The original project IDs and review decisions have already been
-- replaced. Their competing spellings are detected at source.
update pg_temp.transfer set hold='ambiguous project key',ownership=null
where kind='project' and ownership is not null and ambiguous_key;

update pg_temp.transfer set hold='invalid project history',ownership=null
where kind='project' and ownership is not null and invalid_history;
update pg_temp.transfer set hold='invalid project history'
where kind in ('note','save','task','tracking') and invalid_history;

-- Source blobs and error text can carry unreviewed contact data. Keep the
-- whole record private until a separately reviewed masking step has run.
update pg_temp.transfer set hold='raw source pending', ownership=null
where kind='project' and ownership is not null and (
  payload->'source_data' is distinct from '{}'::jsonb
  or payload->'detail_data' is distinct from 'null'::jsonb
  or payload->'detail_error' is distinct from 'null'::jsonb
);

-- A missing mail history must never look like a fresh opportunity. Do not
-- partially restore a project when any dependent row is unsafe or unsupported.
update pg_temp.transfer set hold=case when lead_optout then 'lead opt-out' else 'requires separate review' end
where kind not in ('project','note','save','task','tracking','communication','suppression');

-- A suppression belongs to a workspace independently of projects, including
-- when the creator has left. Never infer scope from an email or mailbox.
with approved as (
  select source_id,(array_agg(tenant_id))[1] as owner
  from pg_temp.suppression_decisions group by source_id
  having count(*)=1 and count(tenant_id)=1 and bool_and(reviewed is true and source_allowed is true)
)
update pg_temp.transfer x set ownership=t.id
from approved d join public.tenants t on t.id=d.owner
where x.kind='suppression' and x.source_id=d.source_id and x.project_id is null and not x.invalid_history
  and x.payload->>'email' ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
  and not exists(select from pg_temp.transfer s where s.kind='suppression'
    and s.source_id<>x.source_id and s.payload->>'email'=x.payload->>'email')
  and (x.payload->>'created_by' is null or exists(
    select from public.tenant_members m where m.tenant_id=t.id
      and m.user_id::text=x.payload->>'created_by' and sitefinder_authz.active_account(m.user_id)));
update pg_temp.transfer set hold='suppression review required'
where kind='suppression' and ownership is null;
-- At recovery only: withhold matches from the single-operator source
-- unless the suppression is restored with the same owner. Do not copy
-- another team's list or apply this comparison to independent tenants.
update pg_temp.transfer p set hold='unresolved opt-out',ownership=null
where p.kind='project' and p.ownership is not null and (p.marker_optout or exists(
  select from pg_temp.transfer s where s.kind='suppression'
    and (s.hold is not null or s.ownership is distinct from p.ownership)
    and lower(btrim(s.payload->>'email'))=lower(btrim(p.payload->>'marker_email'))
));
-- Only completed, project-local manual calls with a verified author can
-- travel with a project. Mail, delivery state and provider links never do.
update pg_temp.transfer set hold='communication review required'
where kind='communication' and (
  invalid_call or project_id is null or payload->>'channel' is distinct from 'phone'
  or payload->>'status' is distinct from 'logged'
  or (payload->>'direction' in ('internal','outbound','inbound')) is not true
  or payload->>'outreach_lead_id' is not null
  or payload->>'provider' is not null or payload->>'provider_message_id' is not null
  or payload->>'sender_email' is not null or payload->>'recipient_email' is not null
  or payload->>'occurred_at' is null or not isfinite((payload->>'occurred_at')::timestamptz)
  or (payload->>'occurred_at')::timestamptz > now()
);
update pg_temp.transfer p set hold='dependent history pending',ownership=null
where p.kind='project' and p.ownership is not null and exists(
  select from pg_temp.transfer c where c.project_id=p.source_id and c.hold is not null
);
-- Leads and emails already vetoed their parent above. After masking,
-- a phone address may also match this site. Require a review before
-- restoring it without its original buyer link.
update pg_temp.transfer set hold='other buyer history',ownership=null
where kind='project' and ownership is not null and buyer_history;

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
      when 'communication' then array[c.payload->>'created_by']
      else array[c.payload->>'updated_by'] end as authors
  from pg_temp.transfer c join pg_temp.transfer p on p.source_id=c.project_id and p.kind='project'
  where p.ownership is not null and c.kind in ('note','save','task','tracking','communication')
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
where c.kind not in ('project','suppression') and c.hold is null and p.kind='project' and p.source_id=c.project_id;
update pg_temp.transfer set hold='unresolved parent' where hold is null and ownership is null;

-- Static allowlist. Never copy credentials, mail queues, jobs or triggers.
do $$ declare k text; target text;
begin
  for k,target in select kind,table_name from (values
    (1,'project','ccs_projects'),(2,'note','project_notes'),(3,'save','saved_projects'),
    (4,'task','project_tasks'),(5,'tracking','lead_tracking'),
    (6,'communication','outreach_communications'),(7,'suppression','outreach_suppressions')
  ) as map(pos,kind,table_name) order by pos loop
    execute format('insert into public.%1$I
      select (jsonb_populate_record(null::public.%1$I,payload||jsonb_build_object(''tenant_id'',ownership))).*
      from pg_temp.transfer where kind=$1 and ownership is not null and hold is null',target) using k;
  end loop;
end $$;
