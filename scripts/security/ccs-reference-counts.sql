-- Aggregate preflight only. Separate permission required on a live source.
-- No identifiers leave the query. An alias vetoes automatic assignment;
-- it is never evidence for joining the histories of two projects.
with refs as (
  select project_id from public.ccs_projects
  union select project_id from public.outreach_leads
  union select project_id from public.outreach_communications
  union select project_id from public.outreach_reply_outcomes
  union select project_id from public.saved_projects
  union select project_id from public.project_notes
  union select project_id from public.project_tasks
  union select project_id from public.lead_tracking
  union select project_id from public.attio_sync_links
  union select project_id from public.ccs_project_enrichment
), trimmed as (
  select project_id,lower(btrim(project_id,
    U&'\0009\000a\000b\000c\000d\0020\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\2028\2029\202f\205f\3000\feff')) as spelling
  from refs where project_id is not null
), classified as (
  select project_id,case when spelling ~ '^(site)?[0-9]+$'
    then regexp_replace(spelling,'^(site)?0*(?=[0-9]+$)','') end as site_key
  from trimmed
), counts as (
  select c.*,p.project_id is not null as parent,
    count(*) over(partition by site_key) as spellings
  from classified c left join public.ccs_projects p using(project_id)
)
select count(*) filter(where parent) as projects,
  count(*) filter(where parent and site_key is null) as outside_numeric_format,
  count(*) filter(where parent and site_key is not null and
    project_id !~ '^(site)?[1-9][0-9]{0,63}$') as noncanonical_numeric,
  count(*) filter(where parent and site_key is not null and spellings>1) as affected_by_alias,
  count(*) filter(where not parent) as distinct_unlinked_child_keys,
  count(*) filter(where parent and (spellings>1 or
    project_id !~ '^(site)?[1-9][0-9]{0,63}$')) as projects_for_key_review
from counts;
