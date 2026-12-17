-- Read-only. Use only on an independently verified, approved snapshot.
-- Keep the catalogue checks and the receipt in one statement snapshot.
-- A restricted reader must not return a plausible subset of the history.
with reviewed as materialized (
  select c.oid
  from pg_catalog.pg_class c
  where c.oid = 'supabase_migrations.schema_migrations'::regclass
    and c.relkind = 'r' and c.relpersistence = 'p'
    and not pg_catalog.row_security_active(c.oid)
    and not exists (select from pg_catalog.pg_inherits i
                    where i.inhparent = c.oid or i.inhrelid = c.oid)
    -- Check the catalogue, including fields the reader cannot select.
    and (select count(*) = 3 and bool_and(
           (a.attname in ('version','name') and a.atttypid = 'text'::regtype)
           or (a.attname = 'statements' and a.atttypid = 'text[]'::regtype))
         from pg_catalog.pg_attribute a where a.attrelid = c.oid
           and a.attnum > 0 and not a.attisdropped)
    and exists (select from pg_catalog.pg_constraint k
                join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attname = 'version'
                where k.conrelid = c.oid and k.contype = 'p' and k.convalidated
                  and k.conkey = array[a.attnum])
), receipts as materialized (
  -- Preserve nulls, dimensions, ordering and duplicates without emitting SQL.
  select version,
    encode(sha256(convert_to(
      jsonb_build_array(version, name, statements, array_dims(statements))::text,
      'UTF8')), 'hex') as digest
  from supabase_migrations.schema_migrations
  where exists (select from reviewed)
), complete as (
  select count(*) > 0 and bool_and(version ~ '^([0-9]{12}|[0-9]{14})$') as ok
  from receipts
)
select version, digest from receipts where (select ok from complete)
union all
select null, 'UNVERIFIED' where (select ok from complete) is not true
order by version;
