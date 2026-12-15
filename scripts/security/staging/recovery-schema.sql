-- PostgreSQL 17, isolated fixture only. Never install on a hosted source.
-- Freeze the restored schema before any data projection. A field can change
-- the meaning of a hold even when the export role cannot read that field.
-- Use names and canonical definitions, never cluster-specific OIDs or rows.
do $$ begin
  if current_database() not in ('sf_restore','sf_history') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or current_setting('server_version_num')::int/10000<>17
    then raise exception 'Offline recovery fixture required'; end if;
end $$;

create function :"review_namespace".reviewed_recovery_schema() returns boolean
language sql stable security invoker set search_path=pg_catalog as $schema$
with relations as (
  select n.nspname||'.'||c.relname as relation,c.oid,c.relkind
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('public','auth','history_input') and c.relkind in ('r','p','f','v','m')
), signatures as (
  select relation,relkind,
    (select jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),
        a.attnotnull,a.attidentity,a.attgenerated,a.attndims,a.attcollation::regcollation::text)
        order by a.attname::text collate "C")
     from pg_attribute a where a.attrelid=r.oid and a.attnum>0 and not a.attisdropped) as fields,
    (select jsonb_agg(jsonb_build_array(k.convalidated,pg_get_constraintdef(k.oid))
        order by k.conname::text collate "C")
     from pg_constraint k where k.conrelid=r.oid) as constraints,
    (select jsonb_agg(jsonb_build_array(i.indisvalid,i.indisready,i.indislive,pg_get_indexdef(i.indexrelid))
        order by pg_get_indexdef(i.indexrelid) collate "C")
     from pg_index i where i.indrelid=r.oid) as indexes
  from relations r
), actual as (
  select relation,encode(sha256(convert_to(jsonb_build_array(relkind,fields,constraints,indexes)::text,
    'UTF8')),'hex') as fingerprint
  from signatures
),
-- Independently pinned from the clean offline migration replay and the
-- two private decision tables. Changes require a new schema review.
reviewed(relation,fingerprint) as (values
  ('auth.users','4b9093616f7388a8f5dbf6cd55880335671fe7c6ebb57a7d32ffbaac959dd2d5'),
  ('history_input.decisions','dbe89998ea9912c8123dd4c0bdf1949c34af672a120eed8873bcf78425122384'),
  ('history_input.staff','0cb099a66ffae032ea1a690d405996e5a3a247350fafb19d871f58dacedf877c'),
  ('public.attio_sync_links','d95890fe2f54ff3b6943c39fe8ba129479a05aea8de7ef575748cd4b7e16d944'),
  ('public.ccs_project_enrichment','6b531cca846af116538e88207b6f991bf36e105ad931b2c0031d1f2ea6f9f593'),
  ('public.ccs_project_schedule','4240a202b9e765a744778019ac847fb646bd363e6a115d120faa71bbf393facf'),
  ('public.ccs_projects','5d07a4cad24c6bd1b5ca3d93ad803ebbb8ecd5342fb1fcb91601ffc0f372db8b'),
  ('public.ccs_sync_runs','4735d14d37bf6ed51ddba5e05a96a9156773e897dbdd961cf1104f9936a3c405'),
  ('public.lead_tracking','d13a84e9b86fb658245079d597a88697495df3f6f948c9735c1c62e4bdae140a'),
  ('public.outreach_communications','7f8ea4f2650471ace3e31346f674ba353e9681b3244391479b9135c0d7a122c8'),
  ('public.outreach_leads','d17f4763d48b87580541ea38d5de919b40d74cdb2a2d39262536c2511d4bea4a'),
  ('public.outreach_mailbox_state','29dc38f0656fb4d98971c8939986dfccf8ca61005b482691a2de8d17e925e804'),
  ('public.outreach_oauth_states','230c43fcc61741a49cab4598fd85775d4d3f724fa852e050e3bc44a5183885d0'),
  ('public.outreach_programme_snapshot','b36738dbe597236ba7f038341cfc9b05a0c559fee41748df52806d47cb64249b'),
  ('public.outreach_reply_outcomes','1ec7649914256ca7430aefd39174e0ea96fd3b6b28ccb659a4fd0dc43c267ca2'),
  ('public.outreach_suppressions','89d3ebd8d90eca371960d15e2325a779aaf7483e85418a9e9e0a60da11eee3fb'),
  ('public.phase3_presend_checks','c48f0e0d8c9e9176daa5289d9096c44dc5492b55e84e2c410394875cd5927434'),
  ('public.project_notes','9f3e27ec7d781f0ca364d30fb4f0cea2f77c8080f846c5933d6c3dea3ec35649'),
  ('public.project_tasks','4e161d12bcb930cf74154961f494a70a354430202fbc7ee100ae9858d43fa8e9'),
  ('public.research_candidates','a01566ac737a84935a11abdfb4aea16e93f921d2c0fa6552722720dea91befd9'),
  ('public.research_events','6ea4e0cf5636d89e94e29605e9138c18ec1998d5d49fba6559a9a5ec8d65e69a'),
  ('public.research_runs','8002a91df3b67717bf9268c53db05e67cef0c3d61ef23eb6beb4cd3b6aabf479'),
  ('public.research_tasks','0eb2ffa70d3ec5b42fb52f57a579e6fa4863600be0e1bfb3913d02b31fa90d7f'),
  ('public.saved_projects','8a34b8d6ebcf78180cb06a7de731dca52dc5df7a78e56f9ff303b09e2859b90f'),
  ('public.tenant_members','e6254ed1e713c072a4dc7ff208a20bb887d08e4ab7208c5ad5d7161596dcd781'),
  ('public.tenants','129f3b2641a846cf030f73e191d0d639ad131f5e5d2c81c8d434fcdfbf8cbfcf')
), expected as (
  select * from reviewed where current_database()='sf_history' or relation not like 'history!_input.%' escape '!'
)
select not exists (
  select from expected full join actual using(relation)
  where expected.fingerprint is distinct from actual.fingerprint
)
$schema$;
revoke all on function :"review_namespace".reviewed_recovery_schema() from public,anon,authenticated,service_role;
