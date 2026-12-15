-- Read-only. Use only on an independently verified, approved snapshot.
-- Preserve nulls, dimensions, ordering and duplicates without emitting SQL.
select version,
  encode(sha256(convert_to(
    jsonb_build_array(version, name, statements, array_dims(statements))::text,
    'UTF8')), 'hex') as digest
from supabase_migrations.schema_migrations
order by version;
