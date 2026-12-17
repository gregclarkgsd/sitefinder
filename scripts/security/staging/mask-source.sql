-- Source-side projection for the disposable transfer rehearsal only.
-- Intermediate only: mask-identifiers.sql must run before the snapshot.
-- No account, provider or credential export.
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    then raise exception 'Use only inside the offline restore fixture'; end if;
end $$;
\set review_namespace pg_temp
\ir recovery-schema.sql
\unset review_namespace

-- Review every column, even in empty tables. Only keep listed typed values,
-- synthetic keys and constrained enums. All other fields have an explicit
-- transformation or, on reference-only rows, are discarded entirely.
create temp table projection (
  kind text primary key, relation regclass unique not null,
  keep_fields text[] not null, mask_fields text[] not null,
  reference_only boolean not null default false
) on commit drop;
revoke all on projection from public,anon,authenticated,service_role;
insert into projection values
('project','public.ccs_projects',
 '{project_id,first_seen_at,last_seen_at,last_changed_at,discovered_after_baseline,is_active,site_start_date,site_end_date,site_closed,last_visit_date,detail_last_checked_at,outreach_disposition,outreach_closed_at}',
 '{project_name,main_contractor,client,local_authority,latitude,longitude,payload_hash,source_data,address,site_manager_name,site_manager_job_title,site_manager_phone,marker_email,summary,detail_hash,detail_error,detail_data,outreach_close_reason}'),
('note','public.project_notes','{project_id,updated_by,updated_at}','{project_name,note}'),
('save','public.saved_projects','{project_id,saved_by,created_at}','{project_name}'),
('task','public.project_tasks','{id,project_id,due_date,completed,completed_at,created_by,updated_by,created_at,updated_at}',
 '{project_name,title,details,assigned_email}'),
('tracking','public.lead_tracking','{project_id,stage,assigned_to,next_action_at,updated_by,updated_at}',
 '{assigned_email,next_action}'),
('communication','public.outreach_communications',
 '{id,project_id,outreach_lead_id,direction,channel,status,occurred_at,created_by,created_at}',
 '{sender_email,recipient_email,subject,body,provider,provider_message_id}'),
('suppression','public.outreach_suppressions','{id,created_by,created_at}','{email,reason,source}');
insert into projection values
('enrichment','public.ccs_project_enrichment','{project_id}',
 '{programme_stage,gsd_timing,months_remaining,map_url,ccs_rating,complaints_count,registration_count,has_alerts,has_news,is_ultra_site,sector,work_type,fit_out_state,new_build_housing_state,classification_confidence,classification_evidence,classification_sources,classification_method,researched_at,created_at,updated_at}',true),
('link','public.attio_sync_links','{id,project_id}',
 '{entity_type,source_key,source_name,attio_object_slug,attio_record_id,attio_web_url,sitefinder_url,source_hash,sync_status,sync_error,last_attempted_at,synced_at,created_at,updated_at}',true),
('reply','public.outreach_reply_outcomes','{id,project_id}',
 '{outreach_lead_id,provider_message_id,outcome,confidence,evidence,reply_excerpt,action_status,action_error,attio_deal_record_id,attio_deal_url,created_at,processed_at}',true),
('lead','public.outreach_leads','{id,project_id}',
 '{project_name,recipient_email,recipient_name,company_name,status,email_subject,email_body,sender_email,approved_by,approved_at,skipped_at,sent_at,attio_record_id,created_by,updated_by,created_at,updated_at,attio_synced_at,attio_sync_error,attio_web_url,attio_project_record_id,attio_project_url,attio_company_record_id,attio_person_record_id,follow_up_enabled,follow_up_step,next_follow_up_at,gmail_message_id,gmail_thread_id,gmail_rfc_message_id,last_reply_at,last_bounce_at,last_unsubscribe_at,send_claimed_at,send_error,reply_outcome,reply_outcome_confidence,reply_outcome_evidence,reply_message_id,outcome_processed_at,outcome_action_status,outcome_action_error,attio_deal_record_id,attio_deal_url,lead_source}',true);

create function pg_temp.check_projection() returns void language plpgsql set search_path='' as $$
begin
  if pg_temp.reviewed_recovery_schema() is not true
    or (select count(*) from pg_temp.projection)<>11 or exists(
    select from pg_temp.projection p where
      array(select unnest(p.keep_fields||p.mask_fields) order by 1) is distinct from
      array(select a.attname::text from pg_attribute a
            where a.attrelid=p.relation and a.attnum>0 and not a.attisdropped order by 1)
  ) or exists(
    -- A known column changing to free text must not bypass the mask.
    select from pg_temp.projection p
    join pg_attribute a on a.attrelid=p.relation and a.attname=any(p.keep_fields)
    where a.atttypid is distinct from case
      when a.attname='id' and p.kind='link' then 'bigint'::regtype
      when a.attname in ('id','assigned_to','updated_by','created_by','saved_by','outreach_lead_id')
        then 'uuid'::regtype
      when a.attname in ('project_id','stage','channel','direction','status','outreach_disposition')
        then 'text'::regtype
      when a.attname in ('discovered_after_baseline','is_active','site_closed','completed') then 'boolean'::regtype
      when right(a.attname,5)='_date' then 'date'::regtype
      when right(a.attname,3)='_at' then 'timestamptz'::regtype
    end
  ) then raise exception 'Unreviewed recovery schema' using errcode='P0004'; end if;
end $$;
select pg_temp.check_projection();

-- Match the register's String.trim() set explicitly. A C-locale cluster
-- doesn't recognise all of these as whitespace. Keep internal characters.
create function pg_temp.normalized_text(value text) returns text
language sql immutable strict set search_path='' as $$
  select lower(btrim(value, U&'\0009\000a\000b\000c\000d\0020\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\2028\2029\202f\205f\3000\feff'))
$$;

create function pg_temp.address_key(addr text) returns text
language sql immutable strict set search_path='' as $$
  select pg_temp.normalized_text(addr)
$$;

-- One random token per canonical address for this transaction. Invalid
-- inputs must remain invalid, not become valid synthetic addresses.
create temp table address_tokens (
  address text primary key,
  token text unique not null default (gen_random_uuid()::text||'@example.invalid')
) on commit drop;
revoke all on address_tokens from public,anon,authenticated,service_role;
insert into address_tokens(address)
  select distinct pg_temp.address_key(addr) from (
    select email as addr from auth.users union all
    select email from public.outreach_suppressions union all
    select assigned_email from public.project_tasks union all
    select assigned_email from public.lead_tracking union all
    select marker_email from public.ccs_projects
  ) x where addr is not null;

-- Reject embedded Unicode whitespace before replacing an address with a
-- syntactically valid token. [:space:] alone misses these in the C locale.
create function pg_temp.valid_address_key(addr text) returns boolean
language sql immutable strict set search_path='' as $$
  select addr ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    and addr !~ U&'[\00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]'
$$;

create function pg_temp.mask_address(addr text) returns text
language plpgsql stable strict set search_path='' as $$
declare result text;
begin
  select token into strict result from pg_temp.address_tokens where address=pg_temp.address_key(addr);
  if not pg_temp.valid_address_key(pg_temp.address_key(addr))
    then return 'invalid-'||split_part(result,'@',1); end if;
  return result;
end $$;

create temp table masked_rows(kind text not null,payload jsonb not null,lead_optout boolean) on commit drop;
revoke all on masked_rows from public,anon,authenticated,service_role;
do $$ declare p record;
begin
  for p in select * from pg_temp.projection loop
    -- Keep the raw values in the source query only. Presence of unsafe
    -- content still needs to veto a transfer (including an empty string).
    execute format($sql$
      insert into pg_temp.masked_rows(kind,payload)
      select $1, (select jsonb_object_agg(k,case
          when k=any($2) then v
          when v='null'::jsonb then v
          when k in ('marker_email','assigned_email','email') then to_jsonb(pg_temp.mask_address(r->>k))
          when k='source_data' and v='{}'::jsonb then v
          when k in ('source_data','detail_data') then '{"held":true}'::jsonb
          when k in ('latitude','longitude') then 'null'::jsonb
          else '"[masked]"'::jsonb end)
        from jsonb_each(r) f(k,v)
        where k=any($2) or (not $4 and k=any($3)))
      from (select to_jsonb(t) r from %s t) src
    $sql$,p.relation) using p.kind,p.keep_fields,p.mask_fields,p.reference_only;
  end loop;
end $$;

-- to_jsonb(row) collapses SQL NULL and an explicit JSON null. Compare the
-- original column before discarding keys; only absence permits transfer.
update pg_temp.masked_rows m
set payload=jsonb_set(m.payload,'{detail_data}','{"held":true}'::jsonb)
from public.ccs_projects p
where m.kind='project' and m.payload->>'project_id'=p.project_id
  and p.detail_data='null'::jsonb;

-- Check every lead, not just the site's marker. Preserve the hold even
-- when the project already has a different reason for quarantine. Keep
-- the recipient, matching address and suppression ID out of the snapshot.
-- An unsubscribe may precede its suppression row. Resolve matches at
-- source, before stripping recipients. These addresses never leave it.
create temp table unsubscribed_addresses(address text primary key) on commit drop;
revoke all on unsubscribed_addresses from public,anon,authenticated,service_role;
insert into unsubscribed_addresses
  select distinct pg_temp.address_key(recipient_email) from public.outreach_leads
  where (last_unsubscribe_at is not null or status='suppressed') and pg_temp.address_key(recipient_email)<>'';
update pg_temp.masked_rows m set lead_optout=l.last_unsubscribe_at is not null or l.status='suppressed'
  or exists(select from pg_temp.unsubscribed_addresses u where u.address=pg_temp.address_key(l.recipient_email))
  or exists(select from public.outreach_suppressions s
    where pg_temp.address_key(s.email)=pg_temp.address_key(l.recipient_email))
from public.outreach_leads l
where m.kind='lead' and m.payload->>'id'=l.id::text;
alter table pg_temp.masked_rows add check ((kind='lead')=(lead_optout is not null));
-- Single legacy operator only. Before discarding mail, retain a review
-- flag, never an address or another project's ID. Even older mail needs
-- reconciliation because the masked batch cannot prove delivery state.
alter table pg_temp.masked_rows add column marker_optout boolean, add column buyer_history boolean;
with buyers as (
  select pg_temp.address_key(recipient_email) as address from public.outreach_leads
  union
  select pg_temp.address_key(case when direction='inbound' then sender_email else recipient_email end)
  -- Preserve the review signal for a call with an explicit address too.
  -- Calls with just a lead link are covered by the lead branch above.
  from public.outreach_communications where channel in ('email','phone')
)
update pg_temp.masked_rows m set marker_optout=exists(
  select from pg_temp.unsubscribed_addresses u where u.address=pg_temp.address_key(p.marker_email)
), buyer_history=b.address is not null
from public.ccs_projects p left join buyers b
  on b.address<>'' and b.address=pg_temp.address_key(p.marker_email)
where m.kind='project' and m.payload->>'project_id'=p.project_id;
alter table pg_temp.masked_rows add check ((kind='project')=(marker_optout is not null));
alter table pg_temp.masked_rows add check ((kind='project')=(buyer_history is not null));
