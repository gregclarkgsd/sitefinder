-- Transactional setup for the two disposable import rehearsals only.
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from public.tenants)
    or exists(select from auth.users) then raise exception 'Expected offline restore'; end if;
end $$;
create role sf_catalogue_writer nologin noinherit nobypassrls;
create role sf_alder_import login noinherit;
create role sf_birch_import login noinherit;
\ir ../../tenancy/import-ccs.sql
grant usage on schema sitefinder_authz to sf_alder_import,sf_birch_import;
grant execute on function sitefinder_authz.import_ccs(uuid,uuid,timestamptz,jsonb)
  to sf_alder_import,sf_birch_import;
