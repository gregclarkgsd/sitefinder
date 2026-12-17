-- Workspace catalogue importer. Private operator command, never a browser
-- RPC. No grants to the API or global service role, schedules or dispatchers.
-- Requires the full isolated tenant overlay, not the legacy catalogue.
do $$
begin
  if current_database() not in ('sf_restore','sf_stage','sf_ci')
    or inet_server_addr() is not null or current_setting('listen_addresses') <> ''
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    or exists(select from pg_trigger where tgrelid='public.ccs_projects'::regclass
              and not tgisinternal and tgenabled<>'D')
    or exists(select from public.ccs_projects)
    then raise exception 'Use empty isolated workspace schema'; end if;
end $$;

-- Source rights must be explicitly provisioned. Each connection is scoped
-- by its database login, not an ID taken from the incoming data.
create table sitefinder_authz.ccs_licences (
  tenant_id uuid primary key references public.tenants(id),
  importer name not null unique,
  authorities text[] not null check (cardinality(authorities)>0 and array_ndims(authorities)=1
    and array_position(authorities,null) is null and not (''=any(authorities))),
  expires_at timestamptz not null,
  enabled boolean not null default false,
  site_details boolean not null default false,
  -- Only the operator can attest a reconciled history (including an
  -- empty list for a new tenant). NULL means not reviewed.
  reviewed_hold_digest bytea check (octet_length(reviewed_hold_digest)=32),
  last_batch uuid,
  refreshed_at timestamptz,
  -- Private continuity check over the exact stored keys in this licence.
  -- Keep inactive history in scope and never expose this to the register.
  catalogue_digest bytea check (octet_length(catalogue_digest)=32),
  check ((last_batch is null)=(catalogue_digest is null)),
  check ((last_batch is null)=(refreshed_at is null))
);
alter table sitefinder_authz.ccs_licences enable row level security;
revoke all on sitefinder_authz.ccs_licences from public,anon,authenticated,service_role;

-- A role gets a dedicated connection, never SET ROLE from a shared pool.
-- This overlay creates no credentials. A restricted, non-login role owns
-- only the import function; it has no access to notes, CRM or outreach.
-- This cluster-local role must be created once by a trusted operator.
do $$ begin
  if not exists(select from pg_roles where rolname='sf_catalogue_writer'
    and not (rolsuper or rolcanlogin or rolbypassrls or rolcreaterole or rolcreatedb or rolinherit))
    or exists(select from pg_auth_members where member='sf_catalogue_writer'::regrole
                  or roleid='sf_catalogue_writer'::regrole)
    then raise exception 'Expected isolated catalogue writer'; end if;
end $$;
grant usage on schema sitefinder_authz to sf_catalogue_writer;
grant select, update(last_batch,refreshed_at,catalogue_digest) on sitefinder_authz.ccs_licences to sf_catalogue_writer;
create policy own_licence on sitefinder_authz.ccs_licences to sf_catalogue_writer
  using(importer=session_user and enabled and expires_at>statement_timestamp())
  with check(importer=session_user and enabled and expires_at>statement_timestamp());

-- Never seed a contractor's holds from another workspace or from visible
-- contacts. Operator-only, canonical CCS project numbers, no free text.
create table sitefinder_authz.ccs_history_holds (
  tenant_id uuid not null references sitefinder_authz.ccs_licences(tenant_id),
  site_number text not null check (site_number ~ '^[1-9][0-9]{0,23}$'),
  primary key(tenant_id,site_number)
);
alter table sitefinder_authz.ccs_history_holds enable row level security;
revoke all on sitefinder_authz.ccs_history_holds from public,anon,authenticated,service_role;
grant select on sitefinder_authz.ccs_history_holds to sf_catalogue_writer;
create policy own_history on sitefinder_authz.ccs_history_holds for select to sf_catalogue_writer
  using (tenant_id=(select tenant_id from sitefinder_authz.ccs_licences));

-- Keep the contractor change time across unrelated listing updates.
-- Never copy the earlier identity, phone numbers, addresses or free text.
alter table public.ccs_projects add column last_change_evidence jsonb,
  add column last_contractor_change_at timestamptz,
  add constraint contractor_change_window check(last_contractor_change_at is null or
    (first_seen_at is not null and last_changed_at is not null and isfinite(last_contractor_change_at)
      and first_seen_at<last_contractor_change_at and last_contractor_change_at<=last_changed_at));
grant select(last_change_evidence,last_contractor_change_at),update(last_change_evidence,last_contractor_change_at)
  on public.ccs_projects to sf_catalogue_writer;
grant select(last_change_evidence,last_contractor_change_at) on public.ccs_projects to authenticated;
grant select(tenant_id,project_id,payload_hash,last_changed_at,is_active,
    project_name,client,main_contractor,local_authority,source_data),
  insert(tenant_id,project_id,project_name,client,main_contractor,local_authority,
    source_data,payload_hash,first_seen_at,last_seen_at,last_changed_at,discovered_after_baseline),
  update(project_name,client,main_contractor,local_authority,source_data,payload_hash,
    last_seen_at,last_changed_at,is_active)
  on public.ccs_projects to sf_catalogue_writer;
grant select(detail_data,detail_last_checked_at,site_start_date,site_end_date,site_closed),
  insert(detail_data,detail_last_checked_at,site_start_date,site_end_date,site_closed),
  update(detail_data,detail_last_checked_at,site_start_date,site_end_date,site_closed)
  on public.ccs_projects to sf_catalogue_writer;
create policy import_licensed on public.ccs_projects to sf_catalogue_writer
  using (tenant_id=(select tenant_id from sitefinder_authz.ccs_licences)
    and local_authority=any(array(select unnest(authorities) from sitefinder_authz.ccs_licences)))
  with check (tenant_id=(select tenant_id from sitefinder_authz.ccs_licences)
    and local_authority=any(array(select unnest(authorities) from sitefinder_authz.ccs_licences)));

-- Only one history per numeric site in each workspace, including rows
-- imported by older versions. Existing collisions require operator review.
-- Match the register key contract even for restores outside import_ccs.
-- Masked IDs can be longer than the raw feed's 24 digits.
alter table public.ccs_projects add constraint workspace_ccs_key
  check (project_id ~ '^(site)?[1-9][0-9]{0,63}$');
create unique index workspace_ccs_number on public.ccs_projects
  (tenant_id,(regexp_replace(project_id,'^site','')))
  where project_id ~ '^(site)?[0-9]+$';

-- Only successful commits publish a receipt. No row contents, source
-- permissions or importer identity are exposed to workspace members.
create table public.workspace_imports (
  tenant_id uuid not null references public.tenants(id),
  batch_id uuid not null,
  captured_at timestamptz not null,
  imported_at timestamptz not null,
  baseline boolean not null,
  accepted integer not null check (accepted>0),
  -- For the optional review trigger only. No API role reads this field.
  active_digest bytea not null check(octet_length(active_digest)=32),
  new_projects integer not null check (new_projects between 0 and accepted),
  changed_projects integer not null check (changed_projects between 0 and accepted-new_projects),
  primary key (tenant_id,batch_id),
  unique (tenant_id,captured_at)
);
alter table public.workspace_imports enable row level security;
revoke all on public.workspace_imports from public,anon,authenticated,service_role;
grant insert on public.workspace_imports to sf_catalogue_writer;
create policy import_receipt on public.workspace_imports for insert to sf_catalogue_writer
  with check (tenant_id=(select tenant_id from sitefinder_authz.ccs_licences));
grant select(tenant_id,captured_at,imported_at,baseline,accepted,new_projects,changed_projects)
  on public.workspace_imports to authenticated;
create policy own_imports on public.workspace_imports for select to authenticated
  using (sitefinder_authz.is_tenant_member(tenant_id));

-- Every request names the intended contractor and a strictly increasing
-- source revision. The server supplies first-seen time. This is a delta
-- import: missing markers never remove a project or mark a job closed.
create function sitefinder_authz.import_ccs(
  workspace uuid, batch uuid, captured_at timestamptz, markers jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  licence sitefinder_authz.ccs_licences%rowtype;
  observed timestamptz;
  added int;
  changed int;
  total int;
  withheld int;
  reconciled boolean;
  prior_keys text[];
  new_keys text[];
  actual_keys text[];
  active_keys text[];
  expected_keys text[];
begin
  select * into licence from sitefinder_authz.ccs_licences
    where tenant_id=workspace and importer=session_user for update;
  if not found or licence.expires_at<=clock_timestamp() then
    raise exception 'No current source rights' using errcode='42501';
  end if;
  if licence.reviewed_hold_digest is null
    then raise exception 'Source history review required' using errcode='42501'; end if;
  observed:=clock_timestamp();
  if batch is null or captured_at is null or not isfinite(captured_at)
    or captured_at>observed or captured_at<=licence.refreshed_at
    or batch=licence.last_batch or jsonb_typeof(markers) is distinct from 'array'
    or octet_length(markers::text)>16000000 or jsonb_array_length(markers) not between 1 and 25000
    then raise exception 'Invalid or outdated CCS batch'; end if;
  if exists(select from jsonb_array_elements(markers) m where
      jsonb_typeof(m->'Id') is distinct from 'string' or (m->>'Id') !~ '^(site)?[1-9][0-9]{0,23}$'
      or jsonb_typeof(m->'Name') is distinct from 'string' or length(btrim(m->>'Name')) not between 1 and 500
      or jsonb_typeof(m->'LaId') is distinct from 'string' or not (m->>'LaId'=any(licence.authorities))
      or jsonb_typeof(m->'Client') not in ('null','string')
      or jsonb_typeof(m->'MainContractor') not in ('null','string')
      or jsonb_typeof(m->'MainContractorId') not in ('null','string','number')
      or jsonb_typeof(m->'ClientId') not in ('null','string','number')
      or jsonb_typeof(m->'Latitude') not in ('null','number')
      or jsonb_typeof(m->'Longitude') not in ('null','number')
      or (m ? 'held' and m->'held' not in ('false'::jsonb,'null'::jsonb))
      or exists(select from jsonb_each(m) alias where alias.key in ('SiteId','SiteID')
        and (jsonb_typeof(alias.value) not in ('string','number')
          or regexp_replace(m->>alias.key,'^site','')<>regexp_replace(m->>'Id','^site','')
          or (jsonb_typeof(alias.value)='number' and alias.value>'9007199254740991'::jsonb)))
      or m ?| array['tenant_id','workspace','project_id'])
    then raise exception 'Invalid or out-of-territory CCS marker'; end if;

  -- Detail is a complete site snapshot, not a patch. The operator must
  -- have separate rights. Require exact site and territory before joining.
  if exists(select from jsonb_array_elements(markers) m
      cross join lateral (select m->'Detail' as d) item
      where m ? 'Detail' and (
        not licence.site_details or jsonb_typeof(d) is distinct from 'object'
        or jsonb_typeof(d->'Id') is distinct from 'string'
        or regexp_replace(d->>'Id','^site','') is distinct from regexp_replace(m->>'Id','^site','')
        or (d->'LaId') is distinct from (m->'LaId')
        or d ?| array['tenant_id','workspace','project_id']
        or jsonb_typeof(d->'SiteClosed') is distinct from 'boolean'
        or exists(select from jsonb_each(d) entry where
          (entry.key in ('SiteId','SiteID') and (
            jsonb_typeof(entry.value) not in ('string','number')
            or regexp_replace(d->>entry.key,'^site','','i') is distinct from regexp_replace(m->>'Id','^site','')
            or (jsonb_typeof(entry.value)='number' and entry.value>'9007199254740991'::jsonb)))
          or (entry.key in ('error','Error') and entry.value not in ('null'::jsonb,'false'::jsonb,'""'::jsonb,'0'::jsonb))
          or (entry.key in ('SiteStartDate','SiteEndDate','LastVisitDate')
            and entry.value<>'null'::jsonb and d->>entry.key !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
          or (entry.key in ('Address','Summary','ContractorText','SiteManagerFirstName',
            'SiteManagerLastName','SiteManagerJobTitle','SiteManagerPhone')
            and jsonb_typeof(entry.value) not in ('null','string')))
      )) then raise exception 'CCS site details not accepted'; end if;

  -- Fail a duplicate batch even when both spellings would be held.
  if exists(select from jsonb_array_elements(markers) m
    group by regexp_replace(m->>'Id','^site','') having count(*)>1)
    then raise exception 'Duplicate CCS project'; end if;
  -- The licence lock serialises this workspace's imports. Reconcile the
  -- entire visible history, even when the delta contains just one job.
  -- The constrained site key alphabet excludes the delimiters below.
  select coalesce(array_agg(project_id order by project_id collate "C"),'{}')
    into prior_keys from public.ccs_projects where tenant_id=workspace;
  if (licence.last_batch is null and cardinality(prior_keys)<>0) or
    (licence.last_batch is not null and licence.catalogue_digest is distinct from
      sha256(convert_to(workspace::text||':'||licence.last_batch::text||':'||
        array_to_string(prior_keys,','),'UTF8')))
    then raise exception 'Stored project references require reconciliation' using errcode='42501'; end if;
  with holds as materialized (
    select site_number from sitefinder_authz.ccs_history_holds where tenant_id=workspace
  ), projected as (
    select regexp_replace(m->>'Id','^site','') as number,
      jsonb_strip_nulls(jsonb_build_object(
        'Name',btrim(m->>'Name'),'LaId',m->>'LaId','MainContractor',m->>'MainContractor',
        'MainContractorId',m->'MainContractorId','Client',m->>'Client','ClientId',m->'ClientId',
        -- Validate at this marker's capture, never a later refresh of a
        -- different job. Invalid optional facts stay unknown independently.
        'PublicationDate',case when jsonb_typeof(m->'PublicationDate')='string'
          and m->>'PublicationDate' ~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
          and pg_input_is_valid(m->>'PublicationDate','date')
          and (m->>'PublicationDate') collate "C" <= to_char(captured_at at time zone 'Europe/London','YYYY-MM-DD')
          then m->>'PublicationDate' end,
        'ProjectType',case when jsonb_typeof(m->'ProjectType')='string'
          and length(m->>'ProjectType') between 1 and 80
          and lower((m->>'ProjectType') collate pg_catalog.pg_c_utf8)<>'unknown'
          and right(m->>'ProjectType',1)<>' '
          and (m->>'ProjectType') collate pg_catalog.pg_c_utf8 ~ '^[[:alpha:]][[:alnum:] &’''()/–-]*$'
          then m->>'ProjectType' end,
        'Latitude',m->'Latitude','Longitude',m->'Longitude')) as data,
      case when m ? 'Detail' then jsonb_strip_nulls(jsonb_build_object(
        'Address',m->'Detail'->'Address','Summary',m->'Detail'->'Summary',
        'ContractorText',m->'Detail'->'ContractorText','SiteManagerFirstName',m->'Detail'->'SiteManagerFirstName',
        'SiteManagerLastName',m->'Detail'->'SiteManagerLastName','SiteManagerJobTitle',m->'Detail'->'SiteManagerJobTitle',
        'SiteManagerPhone',m->'Detail'->'SiteManagerPhone','SiteClosed',m->'Detail'->'SiteClosed',
        'SiteStartDate',(m->'Detail'->>'SiteStartDate')::date,'SiteEndDate',(m->'Detail'->>'SiteEndDate')::date,
        'LastVisitDate',(m->'Detail'->>'LastVisitDate')::date)) end as detail
    from jsonb_array_elements(markers) m
  ), eligible as (
    select f.* from projected f where not exists (
      select from holds h where h.site_number=f.number
    )
  ), resolved as (
    select coalesce(p.project_id,'site'||f.number) as key,f.data,
      -- An unchanged marker may reuse its last verified snapshot. Never
      -- carry a previous firm's person over a change of contractor or site.
      case when f.detail is not null then f.detail
        when licence.site_details and p.is_active and p.source_data=f.data then p.detail_data end as detail,
      case when f.detail is not null then captured_at
        when licence.site_details and p.is_active and p.source_data=f.data then p.detail_last_checked_at end as checked,
      p.project_id is null as fresh,p.payload_hash as previous,p.is_active as was_active
    from eligible f left join public.ccs_projects p on p.tenant_id=workspace
      and p.project_id ~ '^(site)?[0-9]+$' and regexp_replace(p.project_id,'^site','')=f.number
  ), aligned as materialized (
    select *,encode(sha256(convert_to(jsonb_build_array(data,detail)::text,'UTF8')),'hex') as fingerprint
      from resolved
  ), written as (
    insert into public.ccs_projects as p(tenant_id,project_id,project_name,client,main_contractor,local_authority,
      source_data,payload_hash,first_seen_at,last_seen_at,last_changed_at,discovered_after_baseline,
      detail_data,detail_last_checked_at,site_start_date,site_end_date,site_closed)
    select workspace,key,data->>'Name',data->>'Client',data->>'MainContractor',data->>'LaId',
      data,fingerprint,observed,observed,observed,licence.last_batch is not null,
      detail,checked,(detail->>'SiteStartDate')::date,(detail->>'SiteEndDate')::date,
      (detail->>'SiteClosed')::boolean from aligned
    on conflict (tenant_id,project_id) do update set
      project_name=excluded.project_name,client=excluded.client,main_contractor=excluded.main_contractor,
      local_authority=excluded.local_authority,source_data=excluded.source_data,payload_hash=excluded.payload_hash,
      detail_data=excluded.detail_data,detail_last_checked_at=excluded.detail_last_checked_at,
      site_start_date=excluded.site_start_date,site_end_date=excluded.site_end_date,site_closed=excluded.site_closed,
      last_contractor_change_at=case when
        (p.source_data->'MainContractor',p.source_data->'MainContractorId') is distinct from
        (excluded.source_data->'MainContractor',excluded.source_data->'MainContractorId')
        then observed else p.last_contractor_change_at end,
      last_change_evidence=case when p.payload_hash<>excluded.payload_hash or not p.is_active then
        jsonb_build_object('at',observed,'kinds',array_remove(array[
          case when not p.is_active then 'returned' end,
          case when (p.source_data->'MainContractor',p.source_data->'MainContractorId') is distinct from
            (excluded.source_data->'MainContractor',excluded.source_data->'MainContractorId') then 'contractor' end,
          case when (p.source_data->'Client',p.source_data->'ClientId') is distinct from
            (excluded.source_data->'Client',excluded.source_data->'ClientId') then 'client' end,
          case when p.source_data->'Name' is distinct from excluded.source_data->'Name' then 'name' end,
          case when p.source_data->'ProjectType' is distinct from excluded.source_data->'ProjectType' then 'project_type' end,
          case when p.source_data->'PublicationDate' is distinct from excluded.source_data->'PublicationDate' then 'publication' end,
          case when (p.source_data->'LaId',p.source_data->'Latitude',p.source_data->'Longitude') is distinct from
            (excluded.source_data->'LaId',excluded.source_data->'Latitude',excluded.source_data->'Longitude') then 'location' end,
          case when p.detail_data is null and excluded.detail_data is not null then 'details_added'
               when p.detail_data is not null and excluded.detail_data is null then 'details_unavailable' end,
          case when p.detail_data is not null and excluded.detail_data is not null and
            p.site_closed is distinct from excluded.site_closed then 'status' end,
          case when p.detail_data is not null and excluded.detail_data is not null and
            (p.site_start_date,p.site_end_date) is distinct from (excluded.site_start_date,excluded.site_end_date)
            then 'programme' end,
          case when p.detail_data is not null and excluded.detail_data is not null and
            (p.detail_data->'SiteManagerFirstName',p.detail_data->'SiteManagerLastName',
             p.detail_data->'SiteManagerJobTitle',p.detail_data->'SiteManagerPhone') is distinct from
            (excluded.detail_data->'SiteManagerFirstName',excluded.detail_data->'SiteManagerLastName',
             excluded.detail_data->'SiteManagerJobTitle',excluded.detail_data->'SiteManagerPhone') then 'contact' end,
          case when p.detail_data is not null and excluded.detail_data is not null and
            (p.detail_data->'Summary',p.detail_data->'Address',p.detail_data->'ContractorText',p.detail_data->'LastVisitDate')
            is distinct from (excluded.detail_data->'Summary',excluded.detail_data->'Address',
             excluded.detail_data->'ContractorText',excluded.detail_data->'LastVisitDate') then 'site_record' end
        ],null)) else p.last_change_evidence end,
      last_seen_at=observed,last_changed_at=case when p.payload_hash<>excluded.payload_hash
        or not p.is_active then observed else p.last_changed_at end,is_active=true
    returning project_id
  )
  select count(*),count(*) filter(where fresh and licence.last_batch is not null),
    count(*) filter(where not fresh and (not was_active or previous<>fingerprint)),
    (select count(*) from projected)-(select count(*) from eligible),
    (select sha256(convert_to(workspace::text||':'||coalesce(
      string_agg(site_number,',' order by site_number collate "C"),''),'UTF8')) from holds)
      =licence.reviewed_hold_digest,
    array(select key from aligned where fresh)
    into total,added,changed,withheld,reconciled,new_keys
    from written join aligned on key=project_id;
  if reconciled is not true then
    raise exception 'Source history review required' using errcode='42501';
  end if;
  if total=0 or total+withheld<>jsonb_array_length(markers) or licence.expires_at<=clock_timestamp() then
    raise exception 'CCS batch not accepted'; end if;
  -- Predict membership from the prior set and accepted new keys, then
  -- independently reread storage before advancing either receipt.
  select array_agg(k order by k collate "C") into expected_keys
    from unnest(prior_keys||new_keys) k;
  select array_agg(project_id order by project_id collate "C"),
    array_agg(project_id order by project_id collate "C") filter(where is_active)
    into actual_keys,active_keys
    from public.ccs_projects where tenant_id=workspace;
  if actual_keys is distinct from expected_keys or coalesce(cardinality(active_keys),0)<total
    then raise exception 'Stored project references require reconciliation' using errcode='42501'; end if;
  update sitefinder_authz.ccs_licences set last_batch=batch,refreshed_at=captured_at,
    catalogue_digest=sha256(convert_to(workspace::text||':'||batch::text||':'||
      array_to_string(expected_keys,','),'UTF8'))
    where tenant_id=workspace;
  if not found then raise exception 'CCS binding changed'; end if;
  insert into public.workspace_imports(tenant_id,batch_id,captured_at,imported_at,
      baseline,accepted,new_projects,changed_projects,active_digest)
    values(workspace,batch,captured_at,clock_timestamp(),licence.last_batch is null,total,added,changed,
      sha256(convert_to(workspace::text||':'||batch::text||':active:'||array_to_string(active_keys,','),'UTF8')));
  return jsonb_build_object('baseline',licence.last_batch is null,'accepted',total,'new',added,
    'changed',changed,'withheld',withheld);
end $$;

revoke all on function sitefinder_authz.import_ccs(uuid,uuid,timestamptz,jsonb)
  from public,anon,authenticated,service_role;
grant create on schema sitefinder_authz to sf_catalogue_writer;
alter function sitefinder_authz.import_ccs(uuid,uuid,timestamptz,jsonb) owner to sf_catalogue_writer;
revoke create on schema sitefinder_authz from sf_catalogue_writer;
