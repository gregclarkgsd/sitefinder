-- Private source savepoint only. Explicit fictional *exclusion* reviews,
-- independent of assignment, source entitlement or permission to publish.
-- Both reviewers withheld disputed keys. Never guess a tenant from an actor.
create temp table source_scope (
  original text primary key, alder boolean not null, birch boolean not null,
  check (alder or birch)
) on commit drop;
revoke all on source_scope from public,anon,authenticated,service_role;
insert into source_scope
  select k,true,false from unnest(array['one','wrong-actor','future-call','no-rights',
    'mail-pending','wrong-caller','mail-only','optout-pending','unsubscribe-source',
    'unsubscribe-lead','unsubscribe-marker','45','47','48','orphan']) k
  union all select k,false,true from unnest(array['two','unverified',
    'wrong-assignee','unknown-caller','46','49']) k
  -- Preserve Birch's existing exclusion. The reviewed project decision
  -- also names Alder, despite the task referring to the other team.
  union all select k,true,true from unnest(array['unknown','conflicting','wrong-task','42','43','44']) k;
\if :{?missing_review}
  delete from pg_temp.source_scope where original='orphan';
\endif
\if :{?wrong_hold_scope}
  -- Both source decisions are known but neither job is published.
  -- Swap the exclusions before sealing, preserving both totals.
  update pg_temp.source_scope set alder=birch,birch=alder
    where original in ('mail-pending','wrong-assignee');
\endif
\if :{?narrow_unknown_scope}
  -- The unknown site has no candidate owner. An extra exclusion on
  -- another site cannot compensate for leaving it out of Alder's review.
  update pg_temp.source_scope set alder=not alder where original in ('unknown','wrong-assignee');
\endif

-- A feed alias must have the same synthetic number even when the recovery
-- tokens are distinct. These are fictional future feed IDs, not row IDs.
create temp table feed_aliases (
  original text primary key, site_number text not null unique default
    ('9'||lpad(('x'||left(replace(gen_random_uuid()::text,'-',''),15))::bit(60)::bigint::text,23,'0'))
) on commit drop;
revoke all on feed_aliases from public,anon,authenticated,service_role;
insert into feed_aliases(original)
  select distinct regexp_replace(lower(btrim(original)),'^site(?=[0-9]+$)','')
    from pg_temp.recovery_ids where namespace='project';
do $$ begin
  if exists(select from pg_temp.feed_aliases a full join pg_temp.source_scope s using(original)
    where a.original is null or s.original is null)
    then raise exception 'Missing or extraneous exclusion review'; end if;
end $$;

select jsonb_agg(jsonb_build_object('project',pg_temp.mask_id('project',r.original),
  'site',a.site_number,'alder',s.alder,'birch',s.birch)) as scope,
  encode(sha256(convert_to(string_agg(pg_temp.mask_id('project',r.original)||':'||a.site_number||
    ':'||s.alder::int||':'||s.birch::int,',' order by pg_temp.mask_id('project',r.original) collate "C"),
    'UTF8')),'hex') as mapping_digest,
  encode(sha256(convert_to('20000000-0000-4000-8000-000000000001:'||
    string_agg(distinct a.site_number collate "C",',' order by a.site_number collate "C")
      filter(where s.alder),'UTF8')),'hex') as alder_digest,
  encode(sha256(convert_to('20000000-0000-4000-8000-000000000002:'||
    string_agg(distinct a.site_number collate "C",',' order by a.site_number collate "C")
      filter(where s.birch),'UTF8')),'hex') as birch_digest
from pg_temp.recovery_ids r join pg_temp.feed_aliases a
  on regexp_replace(lower(btrim(r.original)),'^site(?=[0-9]+$)','')=a.original
join pg_temp.source_scope s on s.original=a.original where r.namespace='project'
\gset feed_
