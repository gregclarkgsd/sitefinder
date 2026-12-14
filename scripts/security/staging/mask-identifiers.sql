-- Included only in the isolated synthetic source transaction. Do not trust
-- a text column's name as a guarantee that it still has an enum constraint.
do $$ begin
  if exists(select from pg_temp.masked_rows where
    payload->>'stage' not in ('new','reviewing','contacted','quoting','won','lost')
    or payload->>'outreach_disposition' not in ('open','deal_created','dead','manual_review')
    or payload->>'channel' not in ('email','phone','note')
    or payload->>'direction' not in ('outbound','inbound','internal')
    or payload->>'status' not in ('draft','approved','queued','sent','delivered','received','replied','bounced','failed','logged'))
    then raise exception 'Unreviewed recovery state'; end if;
end $$;

-- Classify aliases across projects, dependants and decisions before replacing keys.
create temp table recovery_ids (
  namespace text not null, original text not null check (pg_temp.normalized_text(original)<>''),
  -- Collision and exclusion checks only. Never join an actor or decision on this key.
  site_key text generated always as (
    case when namespace='project' then regexp_replace(pg_temp.normalized_text(original),'^(site)?0*(?=[0-9]+$)','') end
  ) stored,
  token uuid unique not null default gen_random_uuid(),
  ambiguous boolean not null default false, primary key(namespace,original)
) on commit drop;
revoke all on recovery_ids from public,anon,authenticated,service_role;
insert into recovery_ids(namespace,original)
  select 'project',project_id from pg_temp.source_decisions
  union select 'actor',id::text from auth.users
  union select 'project',payload->>'project_id' from pg_temp.masked_rows where payload->>'project_id' is not null
  union select kind,payload->>'id' from pg_temp.masked_rows where payload->>'id' is not null;

with aliases as (
  select original,count(*) over(partition by site_key) as spellings
  from pg_temp.recovery_ids where site_key ~ '^[0-9]+$'
)
update pg_temp.recovery_ids r set ambiguous=true from aliases a
where r.namespace='project' and r.original=a.original
  and (a.spellings>1 or r.original !~ '^(site)?[1-9][0-9]{0,63}$');

-- Preserve the register's decimal text contract without reusing any source
-- key or casting the identifier through a JS Number. Encode all UUID bytes.
create function pg_temp.mask_id(ns text, raw_id text) returns text
language plpgsql stable strict set search_path='' as $$
declare replacement uuid;
begin
  select token into strict replacement from pg_temp.recovery_ids where namespace=ns and original=raw_id;
  if ns='project' then
    return (select '9'||string_agg(lpad(get_byte(uuid_send(replacement),i)::text,3,'0'),'' order by i)
      from generate_series(0,15) i);
  end if;
  return replacement::text;
end $$;

do $$ begin
  if exists(with originals as (
      select site_key as key
      from pg_temp.recovery_ids where namespace='project'
    ), replacements as materialized (
      select pg_temp.mask_id('project',original) as key
      from pg_temp.recovery_ids where namespace='project'
    ) select from originals join replacements using(key))
    then raise exception 'Masked project collides with original identifier'; end if;
end $$;

-- Only boolean review signals travel alongside the projected fields.
-- Check observations before the shift hides future or infinite values.
-- Planned start, finish, callback and due dates may legitimately be future.
alter table pg_temp.masked_rows add column ambiguous_key boolean, add column invalid_call boolean,
  add column invalid_history boolean;
update pg_temp.masked_rows m set invalid_history=not coalesce(
  isfinite(p.first_seen_at) and isfinite(p.last_changed_at) and isfinite(p.last_seen_at)
  and p.first_seen_at<=p.last_changed_at and p.last_changed_at<=p.last_seen_at
  and p.last_seen_at<=now()
  and (p.detail_last_checked_at is null or
    (isfinite(p.detail_last_checked_at) and p.detail_last_checked_at<=now())), false)
from public.ccs_projects p
where m.kind='project' and p.project_id=m.payload->>'project_id';
update pg_temp.masked_rows m set ambiguous_key=r.ambiguous from pg_temp.recovery_ids r
  where m.kind='project' and r.namespace='project' and r.original=m.payload->>'project_id';
update pg_temp.masked_rows set invalid_call=coalesce(
  not isfinite((payload->>'occurred_at')::timestamptz) or (payload->>'occurred_at')::timestamptz>now(),true)
  where kind='communication';

-- A common offset in UTC preserves order and intervals, including across
-- daylight-saving changes. Pseudonymisation only, not anonymity.
set local time zone 'UTC';
do $$ declare delta int := 730 + (get_byte(uuid_send(gen_random_uuid()),0) * 256
                                   + get_byte(uuid_send(gen_random_uuid()),1)) % 2920;
begin
  update pg_temp.masked_rows m set payload=(
    select jsonb_object_agg(k,case
      when v='null'::jsonb then v
      when k='project_id' then to_jsonb(pg_temp.mask_id('project',m.payload->>k))
      when k='id' then to_jsonb(pg_temp.mask_id(m.kind,m.payload->>k))
      when k='outreach_lead_id' then to_jsonb(pg_temp.mask_id('lead',m.payload->>k))
      when k in ('assigned_to','updated_by','created_by','saved_by')
        then to_jsonb(pg_temp.mask_id('actor',m.payload->>k))
      when right(k,5)='_date' then case when isfinite((m.payload->>k)::date)
        then to_jsonb((m.payload->>k)::date - delta) else 'null'::jsonb end
      when right(k,3)='_at' then case when isfinite((m.payload->>k)::timestamptz)
        then to_jsonb((m.payload->>k)::timestamptz - make_interval(days=>delta))
        else 'null'::jsonb end
      else v end)
    from jsonb_each(m.payload) x(k,v)
  );
end $$;
