-- Reconnect after rollback: receipts persist but no business rows do.
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' then raise exception 'Offline restore only'; end if;
  if exists(select from public.ccs_projects) or exists(select from public.tenants)
    or exists(select from auth.users)
    or (select count(*) from recovery_review.receipts)<>70
    or (select count(hold) from recovery_review.receipts)<>56
    or (select count(*) from recovery_review.receipts where kind='link' and hold='requires separate review')<>3
    or (select count(*) from recovery_review.receipts where kind='lead' and hold='lead opt-out')<>4
    or (select count(*) from recovery_review.receipts where kind='project' and hold='unresolved opt-out')<>2
    or (select count(distinct kind) from recovery_review.receipts)<>11
    or not (select relrowsecurity from pg_class where oid='recovery_review.receipts'::regclass)
    or exists(select from pg_publication_tables where schemaname='recovery_review')
    or exists(select from unnest(array['anon','authenticated','service_role']) r where
      has_schema_privilege(r,'recovery_review','USAGE,CREATE')
      or has_table_privilege(r,'recovery_review.receipts','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      or has_any_column_privilege(r,'recovery_review.receipts','SELECT,INSERT,UPDATE,REFERENCES'))
    then raise exception 'Recovery receipt reconciliation or privacy failure'; end if;
end $$;
