-- Offline legacy-to-workspace transfer test. No external dump or files.
-- Real legacy schema first, then roll back the fixture and copy across a
-- synthetic snapshot in memory. Never relax workspace.sql's empty-DB guard.
\set ON_ERROR_STOP 1
begin;
set local time zone 'UTC';
set local statement_timeout = '30s';
set local lock_timeout = '3s';
-- This disposable restore is single use. A missing acknowledgement is
-- not permission to begin again over an existing receipt set.
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>''
    then raise exception 'Use the empty offline restore only'; end if;
  -- Check before reading tables locked by a concurrent schema rehearsal.
  if not pg_try_advisory_lock(82308) then raise exception 'Recovery in progress'; end if;
  if exists(select from auth.users)
    or exists(select from public.tenants) or exists(select from public.ccs_projects)
    or exists(select from public.saved_projects) or exists(select from public.project_tasks)
    or exists(select from public.outreach_communications) or exists(select from public.outreach_suppressions)
    or exists(select from public.lead_tracking) or exists(select from public.project_notes) or exists(select from public.outreach_leads)
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    then raise exception 'Use the empty offline restore only'; end if;
  if to_regnamespace('recovery_review') is not null then
    raise exception 'Recovery receipts already exist; reconcile before retry';
  end if;
end $$;
savepoint legacy;
insert into auth.users(id,email,email_confirmed_at) values
  ('10000000-0000-4000-8000-000000000001','one@example.test',now()),
  ('10000000-0000-4000-8000-000000000002','two@example.test',now());
insert into public.ccs_projects(project_id,project_name,payload_hash,discovered_after_baseline)
  select p,p,'fixture',false from unnest(array['one','two','unknown','conflicting','unverified','wrong-actor',
    'future-call','wrong-task','wrong-assignee','no-rights','mail-pending','wrong-caller','mail-only','unknown-caller','optout-pending',
    'unsubscribe-source','unsubscribe-lead','unsubscribe-marker']) p;
update public.ccs_projects set marker_email=E'\tCanary@Example.Test\r\n' where project_id='unsubscribe-marker';
update public.ccs_projects set marker_email=U&'\00a0Mixed@Example.Test\feff' where project_id='optout-pending';
\if :{?split_optout}
  -- The legacy source was operated by one company. A disputed match
  -- cannot become an unprotected project or disclose the other list.
  update public.ccs_projects set marker_email=' ONE@example.test ' where project_id='two';
\endif
insert into public.ccs_projects(project_id,project_name,payload_hash,discovered_after_baseline)
  select p,p,'fixture',false from unnest(array['42','site42','43','site44','45','46','47','48','49']) p;
update public.ccs_projects set source_data='{"hidden":"synthetic"}' where project_id='45';
update public.ccs_projects set detail_data='{"private":"fixture"}' where project_id='46';
update public.ccs_projects set detail_error='synthetic upstream error' where project_id='47';
insert into public.ccs_project_enrichment(project_id) values ('48');
insert into public.attio_sync_links(project_id,entity_type,source_key,attio_object_slug)
  values ('49','project','fixture','projects');
-- Same apparent key as accepted projects, but not project associations.
insert into public.attio_sync_links(entity_type,source_key,attio_object_slug)
  values ('company','one','companies'),('person','two','people');
insert into public.outreach_suppressions(email,reason,created_by)
  select p||'@example.test','test opt-out',('10000000-0000-4000-8000-00000000000'||actor)::uuid
  from (values ('one',1),('two',null),('mixed',null),('no-owner',1),('wrong',2),('no-permission',1)) f(p,actor);
insert into public.outreach_suppressions(email,reason)
  values ('duplicate@example.test','canary'),(' duplicate@example.test ','canary'),('invalid','canary');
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
-- Alternate recipients match an opt-out even with no matching marker,
-- multiple leads or a project that is already held for raw data.
insert into public.outreach_leads(project_id,project_name,recipient_email,status) values
  ('mail-pending','canary',' Mixed@Example.Test ','suppressed'),
  ('46','canary',E'\tTWO@EXAMPLE.TEST\n','suppressed');
-- No suppression entry, a second lead, and a marker-only project.
insert into public.outreach_leads(project_id,project_name,recipient_email,status,last_unsubscribe_at) values
  ('unsubscribe-source','canary','canary@example.test','suppressed',now()),
  ('unsubscribe-lead','canary',U&'\202fCANARY@example.test\3000','queued',null);
insert into public.outreach_communications(project_id,direction,channel,status,created_by,occurred_at,body)
  select p,'internal',channel,'logged',('10000000-0000-4000-8000-00000000000'||actor)::uuid,
    now()-interval '1 day', 'synthetic history '||p
  from (values ('one',1,'phone'),('two',2,'phone'),('wrong-caller',2,'phone'),
    ('mail-only',1,'email'),('unknown-caller',null,'phone'),(null,1,'phone')) f(p,actor,channel);
insert into public.outreach_communications(project_id,direction,channel,status,created_by,occurred_at)
  select 'future-call','internal','phone','logged',saved_by,now()+interval '1 day'
  from public.saved_projects where project_id='one';
-- Canary strings must never reach the snapshot, even on rejected records.
update public.ccs_projects set project_name='canary site',address='canary address',latitude=51.5,
  site_manager_phone='canary phone',summary='canary summary',marker_email=' ONE@EXAMPLE.TEST '
  where project_id='one';
update public.project_tasks set details='canary details';
update public.outreach_communications set subject='canary subject';
update public.outreach_suppressions set source='canary source';
update public.outreach_leads set email_body='canary draft';
update public.attio_sync_links set attio_record_id='canary link';
update public.ccs_project_enrichment set classification_sources='["canary enrichment"]';
update public.outreach_reply_outcomes set reply_excerpt='canary reply';

-- Review decisions must be tokenised with the source data, not inferred
-- later from the masked rows. Preserve even the decisions without parents.
create temp table source_decisions(project_id text,slug text,reviewed boolean,allowed boolean) on commit drop;
revoke all on source_decisions from public,anon,authenticated,service_role;
insert into source_decisions
  select p,slug,reviewed,p<>'no-rights' from (values ('one','alpha',true),('two','beta',true),
    ('conflicting','alpha',true),('conflicting','beta',true),('unverified','beta',false),
    ('wrong-actor','alpha',true),('orphan','alpha',true),('no-rights','alpha',true),
    ('wrong-caller','alpha',true),('mail-only','alpha',true),('unknown-caller','beta',true),
    ('optout-pending','alpha',true),
    ('unsubscribe-source','alpha',true),('unsubscribe-lead','alpha',true),('unsubscribe-marker','alpha',true),
    ('future-call','alpha',true),('42','alpha',true),('site42','beta',true),('43','alpha',true),
    ('site44','beta',true),('44','alpha',true),('45','alpha',true),
    ('46','beta',true),('47','alpha',true),('48','alpha',true),('49','beta',true),
    ('wrong-assignee','beta',true),('wrong-task','alpha',true),('mail-pending','alpha',true)) f(p,slug,reviewed);
\if :{?unknown_owner}
  insert into source_decisions values ('two','unmapped',true,true);
\endif
\if :{?all_raw}
  -- Every source project has a payload. No exceptions for a reviewed owner.
  \ir transfer-volume.sql
  update public.ccs_projects set source_data='{"canary":"private"}';
\endif
-- Explicit synthetic access decisions, independent of historical authorship.
create temp table source_members(
  actor uuid not null, slug text not null check (slug in ('alpha','beta')),
  member_role text not null check (member_role in ('admin','member','viewer')), reviewed boolean
) on commit drop;
revoke all on source_members from public,anon,authenticated,service_role;
insert into source_members values
  ('10000000-0000-4000-8000-000000000001','alpha','admin',true),
  ('10000000-0000-4000-8000-000000000002','beta','member',true);
\if :{?inactive_staff}
  update auth.users set banned_until=now()+interval '1 day' where email='one@example.test';
  insert into auth.users(id,email,email_confirmed_at,deleted_at,is_anonymous)
    select gen_random_uuid(),k||'@example.test',
      case when k='future' then now()+interval '1 day'
        when k='indefinite' then '-infinity'::timestamptz when k<>'unconfirmed' then now() end,
      case when k='deleted' then now() end,k='anonymous'
    from unnest(array['future','unconfirmed','deleted','anonymous','unassigned','rejected',
      'conflict','duplicate-address','DUPLICATE-ADDRESS','indefinite',U&'bad\202faddress']) k;
  insert into source_members
    select id,'alpha','member',email<>'rejected@example.test' from auth.users
    where email not in ('one@example.test','two@example.test','unassigned@example.test')
    union all select id,'beta','admin',true from auth.users where email='conflict@example.test';
\endif
\if :{?shared_history}
  -- The same legacy buyer appears on a separately approved project.
  update public.ccs_projects set marker_email=U&'\202fNOBODY@EXAMPLE.TEST\feff' where project_id='two';
  update public.outreach_leads set recipient_email='unrelated@example.test'
    where recipient_email='nobody@example.test' and :'shared_history'<>'queued';
  update public.outreach_communications
    set channel='email', direction=case when :'shared_history'='reply' then 'inbound' else 'outbound' end,
        status=case when :'shared_history'='reply' then 'received' else 'draft' end,
        sender_email=case when :'shared_history'='reply' then 'nobody@example.test' else 'one@example.test' end,
        recipient_email=case when :'shared_history'='reply' then 'one@example.test' else 'nobody@example.test' end,
        occurred_at=case when :'shared_history'='reply' then now() else now()-interval '3 days' end
    where (project_id='mail-only' and :'shared_history' in ('draft','reply'))
       or (project_id is null and :'shared_history'='unassigned');
  -- Internal email rows can carry an unresolved recipient without a lead.
  update public.outreach_communications set recipient_email='nobody@example.test'
    where project_id='mail-only' and :'shared_history'='internal';
  -- No lead or email evidence. Keep only the fact that the address appears
  -- on an inbound call, even when that call has no assigned project.
  update public.outreach_communications set direction='inbound',sender_email='nobody@example.test'
    where project_id is null and channel='phone' and :'shared_history'='call';
\endif
-- A child and a separate review can carry non-ASCII or tab-padded aliases.
-- Neither should let a site escape its original hold on the next feed.
update public.project_notes set project_id=U&'\0009site0043\00a0' where project_id='site43';
update source_decisions set project_id=U&'\feff044\000a' where project_id='44';
\if :{?invalid_history}
  -- A common date shift can turn tomorrow's events into plausible history.
  update public.ccs_projects set
    first_seen_at=case when :'invalid_history'='future' then now()+interval '1 day' else now() end,
    last_seen_at=case :'invalid_history' when 'future' then now()+interval '1 day'
      when 'unbounded' then 'infinity'::timestamptz else now() end,
    last_changed_at=case :'invalid_history' when 'reversed' then now()-interval '1 day'
      when 'future' then now()+interval '1 day' else now() end,
    detail_last_checked_at=case when :'invalid_history'='future-check' then now()+interval '1 day' end,
    outreach_closed_at=case when :'invalid_history'='closure' then now()+interval '1 microsecond' end,
    last_visit_date=case when :'invalid_history'='visit' then current_date+1 end,
    site_start_date=case when :'invalid_history'='start' then 'infinity'::date end
  where project_id='two';
\endif
\if :{?invalid_child}
  update public.project_notes set updated_at=now()+interval '1 day'
    where project_id='two' and :'invalid_child'='note';
  update public.saved_projects set created_at=now()+interval '1 day'
    where project_id='two' and :'invalid_child'='save';
  update public.lead_tracking set updated_at=now()+interval '1 day'
    where project_id='two' and :'invalid_child'='tracking';
  update public.outreach_communications set created_at=now()+interval '1 day'
    where project_id='two' and :'invalid_child'='call';
  update public.project_tasks set
    completed=:'invalid_child' in ('future','missing','early'),
    completed_at=case :'invalid_child' when 'future' then now()+interval '1 day'
      when 'early' then now()-interval '1 microsecond' when 'open' then now() end,
    updated_at=case :'invalid_child' when 'future' then now()+interval '1 day'
      when 'reversed' then now()-interval '1 microsecond' else now() end,
    due_date=case when :'invalid_child'='due' then 'infinity'::date else due_date end
    where project_id='two';
  -- Positive control. A real completion at the snapshot boundary, a
  -- future deadline and a future callback can coexist on the other site.
  update public.project_tasks set completed=true,completed_at=now() where project_id='one';
\endif
\if :{?invalid_suppression}
  update public.outreach_suppressions set created_at=now()+interval '1 day' where email='one@example.test';
\endif
\if :{?explicit_null_detail}
  -- SQL NULL is absence. A supplied JSON null is still a source payload.
  update public.ccs_projects set detail_data='null'::jsonb where project_id='two';
\endif
\ir mask-source.sql
\ir mask-identifiers.sql
\if :{?feed_replay}
  \ir recovery-scope.sql
\endif
do $$ begin
  begin
    alter table public.project_notes add column unexpected_private_text text;
    perform pg_temp.check_projection();
    raise exception 'Unknown source field was accepted';
  exception when sqlstate 'P0004' then null;
  end;
  begin
    alter table public.ccs_projects alter column last_visit_date type text;
    perform pg_temp.check_projection();
    raise exception 'Changed date type was accepted';
  exception when sqlstate 'P0004' then null;
  end;
  begin
    alter table public.project_tasks alter column details type varchar(2000);
    perform pg_temp.check_projection();
    raise exception 'Changed masked field type was accepted';
  exception when sqlstate 'P0004' then null;
  end;
  begin
    alter table public.outreach_communications drop constraint outreach_communications_direction_check;
    perform pg_temp.check_projection();
    raise exception 'Missing direction constraint was accepted';
  exception when sqlstate 'P0004' then null;
  end;
  begin
    drop index public.outreach_leads_project_id_idx;
    create index outreach_leads_project_id_idx on public.outreach_leads(status);
    perform pg_temp.check_projection();
    raise exception 'Changed project lookup index was accepted';
  exception when sqlstate 'P0004' then null;
  end;
  perform pg_temp.check_projection();
  if exists(select from pg_temp.masked_rows where payload::text ~*
      'canary|@example[.]test|private note|Confirm package buyer|Chase quote|synthetic|fixture|test opt-out')
    or exists(select from pg_temp.masked_rows m cross join lateral jsonb_each_text(m.payload) x(k,v)
      join pg_temp.recovery_ids r on r.original=x.v where k in
        ('project_id','id','assigned_to','updated_by','created_by','saved_by','outreach_lead_id'))
    or (select count(*) from pg_temp.masked_rows where invalid_call)<>
      (select count(*) from public.outreach_communications where occurred_at>now() or created_at>now())
    or not exists(select from pg_temp.masked_rows where invalid_call
      and payload->>'project_id'=pg_temp.mask_id('project','future-call')::text
      and (payload->>'occurred_at')::timestamptz<now())
    or exists(select from pg_temp.masked_rows where kind='task' and
      (payload->>'due_date')::date >= date '2027-01-18' - 729)
    or not exists(select from pg_temp.masked_rows t join pg_temp.masked_rows h
      on t.payload->>'project_id'=h.payload->>'project_id'
      where t.kind='task' and h.kind='tracking' and
        (h.payload->>'next_action_at')::timestamptz - (t.payload->>'due_date')::date=interval '10 hours')
    or (select array_agg(payload->>'project_id' order by payload->>'project_id')
        from pg_temp.masked_rows where marker_optout)
      is distinct from (select array_agg(pg_temp.mask_id('project',k) order by pg_temp.mask_id('project',k))
        from unnest(array['unsubscribe-marker','optout-pending']) k)
    or (select count(*)-count(distinct payload->>'email') from pg_temp.masked_rows where kind='suppression')<>1
    or (select payload->>'marker_email' from pg_temp.masked_rows where kind='project'
        and payload->>'project_id'=pg_temp.mask_id('project','one')::text)
      is distinct from pg_temp.mask_address('one@example.test')
    then raise exception 'Unsafe or incomplete masked snapshot'; end if;
end $$;
-- Review by source ID. The raw-to-token map stays inside the savepoint.
-- Count input relations directly, independently of the masking projection.
create temp table input_counts(kind text primary key, inputs bigint not null) on commit drop;
revoke all on input_counts from public,anon,authenticated,service_role;
do $$ declare p record;
begin
  for p in select kind,relation from pg_temp.projection loop
    execute format('insert into pg_temp.input_counts select $1,count(*) from %s',p.relation) using p.kind;
  end loop;
end $$;
select (select jsonb_agg(m) from pg_temp.masked_rows m) as batch,
  (select jsonb_agg(c) from pg_temp.input_counts c) as counts,
  (select coalesce(jsonb_agg(jsonb_build_object('id',pg_temp.mask_id('actor',u.id::text),
    'email',pg_temp.mask_address(u.email),'slug',d.slug,'member_role',d.member_role)),'[]'::jsonb)
    from auth.users u join (
      select actor,min(slug) slug,min(member_role) member_role from pg_temp.source_members
      group by actor having count(*)=1 and bool_and(reviewed is true)
    ) d on d.actor=u.id
    where u.deleted_at is null and u.is_anonymous is false
      and isfinite(u.email_confirmed_at) and u.email_confirmed_at<=statement_timestamp()
      and (u.banned_until is null or (isfinite(u.banned_until) and u.banned_until<=statement_timestamp()))
      and pg_temp.valid_address_key(pg_temp.address_key(u.email))
      and not exists(select from auth.users x where x.id<>u.id
        and pg_temp.address_key(x.email)=pg_temp.address_key(u.email))) as actors,
  (select jsonb_agg(jsonb_build_object('project_id',pg_temp.mask_id('project',project_id),
    'slug',slug,'reviewed',reviewed,'allowed',allowed)) from source_decisions) as projects,
  pg_temp.mask_id('project','one') as first_project, pg_temp.mask_id('project','two') as second_project,
  (select jsonb_agg(jsonb_build_object('id',pg_temp.mask_id('suppression',s.id::text),
      'slug',f.slug,'allowed',f.p<>'no-permission'))
   from public.outreach_suppressions s
   join (values ('one','alpha'),('two','beta'),('mixed','alpha'),('mixed','beta'),
       ('wrong','alpha'),('no-permission','alpha'),('duplicate','alpha'),('invalid','beta')
       \if :{?unknown_owner}
         ,('one','unmapped')
       \endif
   ) f(p,slug)
       on btrim(s.email)=case when p='invalid' then p else p||'@example.test' end) as reviews
\gset legacy_
-- Pin all masked inputs before the source disappears. This checks transport
-- integrity, not the authority of the reviewer. No original keys included.
select encode(sha256(convert_to(jsonb_build_array(
  :'legacy_batch'::jsonb, :'legacy_counts'::jsonb, :'legacy_actors'::jsonb,
  :'legacy_projects'::jsonb, :'legacy_reviews'::jsonb
)::text,'UTF8')),'hex') as source_commitment
\gset
rollback to legacy;
\if :{?swap_staff_roles}
  select jsonb_agg(jsonb_set(a,'{member_role}',to_jsonb(case a->>'member_role'
    when 'admin' then 'member'::text else 'admin' end)) order by pos) as legacy_actors
  from jsonb_array_elements(:'legacy_actors'::jsonb) with ordinality f(a,pos)
  \gset
\endif
\if :{?swap_project_reviews}
  select jsonb_agg(case when d->>'project_id' in (:'legacy_first_project',:'legacy_second_project')
    then jsonb_set(d,'{slug}',to_jsonb(case d->>'slug' when 'alpha' then 'beta'::text else 'alpha' end))
    else d end order by pos) as legacy_projects
  from jsonb_array_elements(:'legacy_projects'::jsonb) with ordinality f(d,pos)
  \gset
\endif
\if :{?change_suppression_review}
  select jsonb_set(:'legacy_reviews'::jsonb,'{0,allowed}',
    to_jsonb(not (:'legacy_reviews'::jsonb#>>'{0,allowed}')::boolean)) as legacy_reviews
  \gset
\endif
\if :{?change_project_hold}
  select jsonb_agg(case when m->'payload'->>'project_id'=:'legacy_second_project' and m->>'kind'='project'
    then jsonb_set(m,'{buyer_history}','true') else m end order by pos) as legacy_batch
  from jsonb_array_elements(:'legacy_batch'::jsonb) with ordinality f(m,pos)
  \gset
\endif
select encode(sha256(convert_to(jsonb_build_array(
  :'legacy_batch'::jsonb, :'legacy_counts'::jsonb, :'legacy_actors'::jsonb,
  :'legacy_projects'::jsonb, :'legacy_reviews'::jsonb
)::text,'UTF8')),'hex') is not distinct from :'source_commitment' as intact
\gset
\if :intact
\else
  do $$ begin raise exception 'Masked recovery envelope changed'; end $$;
\endif
\unset source_commitment
\ir workspace.sql
\ir identity.sql
\ir research-actions.sql
\ir research.sql
\ir integrations.sql
\ir handoffs.sql
\if :{?feed_replay}
  \ir import-setup.sql
\endif
insert into auth.users(id,email,email_confirmed_at)
  select id,email,now() from jsonb_to_recordset(:'legacy_actors'::jsonb) a(id uuid,email text);
insert into public.tenants(id,name,slug) values
  ('20000000-0000-4000-8000-000000000001','Alpha','alpha'),
  ('20000000-0000-4000-8000-000000000002','Beta','beta');
insert into public.tenant_members(tenant_id,user_id,role)
  select t.id,a.id,a.member_role
  from jsonb_to_recordset(:'legacy_actors'::jsonb) a(id uuid,slug text,member_role text)
  join public.tenants t using(slug);
-- Synthetic expected pairs, used only by the role-isolation checks.
create temp table expected_pairs on commit drop as
  select id as actor,case slug when 'alpha' then :'legacy_first_project' else :'legacy_second_project' end as project
  from jsonb_to_recordset(:'legacy_actors'::jsonb) a(id uuid,slug text);
revoke all on expected_pairs from public,anon,authenticated,service_role;

-- Preserve even unmapped reviews. An inner join could turn a contested
-- decision into a single positive vote before transfer.sql counts it.
create temp table decisions(project_id text,tenant_id uuid,reviewed boolean,source_allowed boolean) on commit drop;
insert into decisions
  select project_id,t.id,d.reviewed,d.allowed
  from jsonb_to_recordset(:'legacy_projects'::jsonb) d(project_id text,slug text,reviewed boolean,allowed boolean)
  left join public.tenants t using(slug);
\unset legacy_projects
create temp table transfer (
  receipt_id uuid unique not null default gen_random_uuid(),
  lead_optout boolean, marker_optout boolean, buyer_history boolean, ambiguous_key boolean, invalid_call boolean,
  invalid_history boolean,
  kind text not null, source_id text not null, payload jsonb not null,
  project_id text generated always as (payload->>'project_id') stored,
  ownership uuid, hold text, primary key(kind,source_id)
) on commit drop;
create index on transfer(project_id);
create temp table suppression_decisions(source_id text,tenant_id uuid,reviewed boolean,source_allowed boolean) on commit drop;
revoke all on suppression_decisions from public,anon,authenticated,service_role;
insert into suppression_decisions
  select s->>'id',t.id,true,(s->>'allowed')::boolean
  from jsonb_array_elements(:'legacy_reviews'::jsonb) s
  left join public.tenants t on t.slug=s->>'slug';
revoke all on transfer,decisions from public,anon,authenticated,service_role;
insert into transfer(kind,source_id,payload,lead_optout,marker_optout,buyer_history,ambiguous_key,invalid_call,invalid_history)
  select kind,coalesce(payload->>'id',payload->>'project_id'),payload,lead_optout,marker_optout,buyer_history,ambiguous_key,invalid_call,invalid_history
  from jsonb_to_recordset(:'legacy_batch'::jsonb)
    m(kind text,payload jsonb,lead_optout boolean,marker_optout boolean,buyer_history boolean,ambiguous_key boolean,invalid_call boolean,invalid_history boolean);
\if :{?missing_date_signal}
  update transfer set invalid_history=null where kind='project' and project_id=:'legacy_second_project';
\endif
\if :{?missing_child_signal}
  update transfer set invalid_history=null where kind='task' and project_id=:'legacy_second_project';
\endif
\if :{?missing_history_signal}
  update transfer set buyer_history=null where kind='project' and project_id=:'legacy_second_project';
\endif
\if :{?missing_detail_signal}
  update transfer set payload=payload-:'missing_detail_signal'::text
    where kind='project' and project_id=:'legacy_second_project';
\endif
\unset legacy_batch
\unset legacy_reviews
\unset legacy_actors

savepoint transfer_start;
\ir transfer.sql
create temp table reconciliation on commit drop as
  select i.kind,i.inputs,count(t.ownership) as restored,count(t.hold) as held
  from jsonb_to_recordset(:'legacy_counts'::jsonb) i(kind text, inputs bigint)
  full join pg_temp.transfer t using(kind) group by i.kind,i.inputs;
revoke all on reconciliation from public,anon,authenticated,service_role;
do $$ begin
  if (select count(*) from pg_temp.reconciliation)<>11
    or exists(select from pg_temp.reconciliation where kind is null or inputs is distinct from restored+held)
    then raise exception 'Input totals do not reconcile by source relation'; end if;
end $$;
select kind,count(*) as inputs,count(ownership) as restored,count(hold) as held
from transfer group by rollup(kind) order by kind;
\if :{?missing_detail_signal}
  \set expected_hold 'raw source pending'
  \ir transfer-held-project.sql
  rollback;
  \echo HOLD: missing detail signal withheld with dependants
  \q
\endif
\if :{?explicit_null_detail}
  \set expected_hold 'raw source pending'
  \ir transfer-held-project.sql
  rollback;
  \echo HOLD: explicit null detail withheld with dependants
  \q
\endif
\if :{?invalid_history}
  \set expected_hold 'invalid project history'
  \ir transfer-held-project.sql
  rollback;
  \echo HOLD: invalid project history withheld with dependants
  \q
\endif
\if :{?invalid_child}
  \set expected_hold 'dependent history pending'
  \ir transfer-held-project.sql
  do $$ begin
    if (select count(*) from pg_temp.transfer,pg_temp.split_projects where project_id=withheld
        and hold in ('invalid project history','communication review required'))<>1
      or not exists(select from public.project_tasks t join public.lead_tracking h using(project_id)
        where t.completed and t.created_at=t.completed_at and t.completed_at=t.updated_at
          and h.next_action_at - t.due_date::timestamp=interval '10 hours')
      then raise exception 'Related history or planned dates lost'; end if;
  end $$;
  rollback;
  \echo HOLD: related history withheld with project
  \q
\endif
\if :{?invalid_suppression}
  do $$ begin
    if (select count(*) from transfer where hold is not null)<>63
      or (select count(*) from transfer where kind='suppression' and invalid_history
        and hold='suppression review required' and ownership is null)<>1
      or not exists(select from transfer s join transfer p
        on p.payload->>'marker_email'=s.payload->>'email'
        where s.kind='suppression' and s.invalid_history and p.kind='project'
          and p.ownership is null and p.hold='unresolved opt-out')
      or (select count(*) from public.outreach_suppressions)<>1
      or (select count(*) from public.ccs_projects)<>1
      or exists(select from transfer x join public.tenants t on t.id=x.ownership where t.slug<>'beta')
      then raise exception 'Invalid suppression time released a buyer or lost an independent hold'; end if;
  end $$;
  rollback;
  \echo HOLD: invalid suppression time preserved
  \q
\endif
\if :{?unknown_owner}
  create temp table disputed on commit drop as
    select :'legacy_first_project'::text as marker, :'legacy_second_project'::text as contested;
  revoke all on disputed from public,anon,authenticated,service_role;
  do $$ begin
    if (select count(*) from transfer where hold is not null)<>69
      or not exists(select from transfer,disputed where kind='project'
          and project_id=contested and hold='no single reviewed owner')
      or not exists(select from transfer,disputed where kind='project'
          and project_id=marker and hold='unresolved opt-out')
      or (select count(*) from decisions where tenant_id is null)<>1
      or (select count(*) from suppression_decisions where tenant_id is null)<>1
      or (select count(*) from transfer where hold='suppression review required')<>8
      or exists(select from transfer where kind<>'suppression' and ownership is not null)
      or (select array_agg(t.slug) from public.outreach_suppressions s
          join public.tenants t on t.id=s.tenant_id) is distinct from array['beta']::text[]
      or exists(select from public.ccs_projects)
      then raise exception 'Unmapped decision disappeared during ownership review'; end if;
  end $$;
  rollback;
  \echo HOLD: disputed ownership preserved
  \q
\endif
\if :{?split_optout}
  \set expected_hold 'unresolved opt-out'
  \ir transfer-held-project.sql
  \if :{?emit_register}
    \ir transfer-register.sql
  \endif
  rollback;
  \echo HOLD: split opt-out withheld without sharing the suppression
  \q
\endif
\if :{?shared_history}
  \set expected_hold 'other buyer history'
  \ir transfer-held-project.sql
  rollback;
  \echo HOLD: shared buyer withheld with dependants
  \q
\endif
\if :{?all_raw}
  \ir transfer-all-raw.sql
  rollback;
  \echo HOLD: zero projects restored; only independently reviewed opt-outs survived
  \q
\endif
\if :{?inactive_staff}
create temp table expected_access on commit drop as
  select :'legacy_first_project'::text as withheld, :'legacy_second_project'::text as restored;
revoke all on expected_access from public,anon,authenticated,service_role;
do $$ begin
  if (select count(*) from auth.users)<>1 or (select count(*) from public.tenant_members)<>1
    or not exists(select from transfer,expected_access where kind='project' and project_id=withheld
      and hold='unresolved opt-out' and ownership is null)
    or not exists(select from transfer,expected_access where kind='project' and project_id=restored
      and hold is null and ownership is not null)
    or not exists(select from public.tenant_members m join public.tenants t on t.id=m.tenant_id
      where t.slug='beta' and m.role='member')
    or (select count(*) from transfer where hold is not null)<>63
    or (select count(*) from transfer where ownership is not null)<>7
    or (select count(*) from transfer where hold='suppression review required')<>8
    or exists(select from transfer x join public.tenants t on t.id=x.ownership where t.slug<>'beta')
    or exists(select from public.outreach_leads) or exists(select from sitefinder_authz.handoffs)
    then raise exception 'Staff review did not preserve isolation and opt-outs'; end if;
end $$;
\else
do $$ begin
  if (select count(distinct actor) from pg_temp.expected_pairs)<>2 then raise exception 'Expected both users'; end if;
  if exists(select from transfer where (ownership is null)=(hold is null))
    or (select count(*) from transfer where hold is not null)<>56
    or (select count(distinct project_id) from transfer where kind='lead' and hold='lead opt-out')<>4
    or (select count(*) from transfer where hold='requires separate review')<>6
    or (select count(*) from transfer where kind='link' and project_id is null
      and ownership is null and hold='requires separate review')<>2
    or (select count(*) from transfer where hold='ambiguous project key')<>4
    or (select count(*) from transfer where hold='raw source pending')<>3
    or (select count(*) from transfer where hold='suppression review required')<>7
    or (select count(*) from transfer where hold='unresolved opt-out')<>2
    or (select count(*) from transfer where hold='actor mismatch')<>5
    or (select count(*) from transfer where hold='communication review required')<>3
    or (select count(*) from transfer where hold='source rights not confirmed')<>1
    or (select count(*) from transfer where hold='dependent history pending')<>7
    or exists(select from public.ccs_project_enrichment)
    or exists(select from public.attio_sync_links)
    or exists(select from public.outreach_reply_outcomes)
    or exists(select from public.outreach_leads)
    or exists(select from sitefinder_authz.handoffs)
    then raise exception 'Incomplete quarantine or outreach reactivated'; end if;
  if exists(
    -- The importer overlay adds two nullable fields. Legacy transfers have
    -- no comparison, so require an explicit null and compare every column.
    with expected as (select kind,ownership,case when kind='project'
        and to_regclass('sitefinder_authz.ccs_licences') is not null
        and not (payload ?| array['last_change_evidence','last_contractor_change_at'])
        then payload || '{"last_change_evidence":null,"last_contractor_change_at":null}'::jsonb else payload end
      from transfer where hold is null),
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
\endif
do $$ declare actor_id uuid; expected text;
begin
  for actor_id,expected in select actor,project from pg_temp.expected_pairs loop
    set local role authenticated;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',actor_id)::text,true);
    if current_user<>'authenticated' or (select array_agg(project_id) from public.ccs_projects) is distinct from array[expected]
      or (select array_agg(project_id) from public.project_notes) is distinct from array[expected]
      or (select array_agg(project_id) from public.saved_projects) is distinct from array[expected]
      or (select array_agg(project_id) from public.project_tasks) is distinct from array[expected]
      or (select array_agg(project_id) from public.lead_tracking) is distinct from array[expected]
      or (select array_agg(project_id) from public.outreach_communications) is distinct from array[expected]
      or (select count(*) from public.outreach_suppressions)<>1
      or not exists(select from public.outreach_suppressions s join public.project_tasks t on t.assigned_email=s.email
        join public.lead_tracking l on l.assigned_email=s.email where s.email like '%@example.invalid')
      or has_table_privilege('pg_temp.suppression_decisions','SELECT')
      or exists(select from public.outreach_leads) or has_table_privilege('pg_temp.transfer','SELECT')
      then raise exception 'Transfer visibility failed'; end if;
    reset role;
  end loop;
end $$;
\if :{?inactive_staff}
  rollback;
  \echo HOLD: inactive staff and ambiguous access excluded; 7 restored, 63 held
  \q
\endif
\unset legacy_first_project
\unset legacy_second_project
\ir transfer-revocation.sql
\if :{?feed_replay}
  \ir recovery-feed.sql
  \ir transfer-register.sql
  rollback;
  \q
\endif
\if :{?emit_register}
  \ir transfer-register.sql
  rollback;
  \q
\endif
-- Exit the client without issuing ROLLBACK after both views saw their
-- records. PostgreSQL must unwind the data and schema when the socket closes.
\if :{?disconnect_transfer}
  \echo disconnecting-with-transfer-uncommitted
  \q
\endif
-- Preserve the outcome, never the row data, across the simulated undo.
select jsonb_agg(jsonb_build_object('receipt_id',receipt_id,'kind',kind,'hold',hold)) as receipts,
  encode(sha256(convert_to(jsonb_agg(jsonb_build_array(receipt_id,kind,hold)
    order by receipt_id)::text,'UTF8')),'hex') as expected_digest
from pg_temp.transfer
\gset
rollback to transfer_start;
create temp table results on commit drop as
  select * from jsonb_to_recordset(:'receipts'::jsonb) r(receipt_id uuid,kind text,hold text);
do $$ begin
  if exists(select from public.ccs_projects) or exists(select from public.project_notes)
    or exists(select from public.lead_tracking) or exists(select from public.project_tasks)
    or exists(select from public.saved_projects)
    or exists(select from public.outreach_communications)
    or exists(select from public.outreach_suppressions)
    or exists(select from pg_temp.transfer t full join pg_temp.results r using(receipt_id,kind)
      where t.receipt_id is null or r.receipt_id is null)
    or (select count(*) from transfer where hold is null and ownership is null)<>70
    then raise exception 'Transfer rollback failed'; end if;
end $$;
rollback;
\if :{?competing_operator}
  -- Between the two transactions, an empty workspace does not mean idle.
  \! psql -Xq -v ON_ERROR_STOP=1 -d sf_restore -f scripts/security/staging/transfer-test.sql
  \if :SHELL_ERROR
    \echo competing-operator-stopped
  \else
    do $$ begin raise exception 'Competing recovery proceeded'; end $$;
  \endif
\endif
\if :{?swap_receipts}
  -- Preserve even the per-kind hold counts; exchange exactly one held
  -- and one accepted project decision after the source has rolled back.
  with ranked as (
    select item,row_number() over(partition by item->>'kind',item->>'hold') rn
    from jsonb_array_elements(:'receipts'::jsonb) item
  )
  select jsonb_agg(case when rn=1 and item->>'kind'='project' and item->>'hold' is null
      then jsonb_set(item,'{hold}','"raw source pending"')
    when rn=1 and item->>'kind'='project' and item->>'hold'='raw source pending'
      then jsonb_set(item,'{hold}','null')
    else item end) as receipts from ranked
  \gset
\endif
\if :{?misclassify_receipt}
  -- Keep the total fixed but lose one CRM link and invent a lead.
  select jsonb_agg(case when rn=1 and item->>'kind'='link'
    then jsonb_set(item,'{kind}','"lead"') else item end) as receipts
  from (select item,row_number() over(partition by item->>'kind') rn
    from jsonb_array_elements(:'receipts'::jsonb) item) changed
  \gset
\endif
-- The caller can retain this opaque commitment before attempting COMMIT.
\echo expected-digest :expected_digest
\ir recovery-receipts.sql
\unset receipts
select pg_advisory_unlock(82308);
