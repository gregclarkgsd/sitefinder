-- Disposable PG17 history exercise only. Call inside the existing transaction.
-- history_closed means the export login (source) or intake login (target)
-- must be disabled. Do not infer the intended state from the observed grants.
set local search_path=pg_catalog;
with scope as (
  select current_database()='sf_history' as source, :'history_closed'::boolean as closed
), boundary as (
  select s.*,n.oid as namespace,n.nspowner,n.nspacl
  from scope s join pg_namespace n
    on n.nspname=case when source then 'history_export' else 'history_hold' end
  join pg_roles owner on owner.oid=n.nspowner and owner.rolsuper
), dedicated as (
  select r.* from pg_roles r where r.rolname in
    ('sf_history_reader','sf_mask_owner','sf_history_review','sf_history_audit')
), objects as (
  select 'schema' as object,nspowner as owner,nspacl as acl from boundary
  union all
  select 'relation.'||c.relname,c.relowner,c.relacl
  from boundary b join pg_class c on c.relnamespace=b.namespace
  where c.relkind in ('r','p','v','m','f','S')
  union all
  select 'function.'||p.proname,p.proowner,coalesce(p.proacl,acldefault('f',p.proowner))
  from boundary b join pg_proc p on p.pronamespace=b.namespace
), actual as (
  -- Ignore owner rights only after verifying the owners below. Include
  -- PUBLIC, unused grants, and the ability to delegate a permission.
  select o.object,a.grantee,a.privilege_type,a.is_grantable
  from objects o cross join lateral aclexplode(o.acl) a
  where a.grantee<>o.owner
), allowed(source,temporary,object,grantee,privilege_type) as (values
  (true,false,'schema','sf_mask_owner','USAGE'),
  (true,true,'schema','sf_history_reader','USAGE'),
  (true,true,'relation.masked','sf_history_reader','SELECT'),
  (true,true,'function.reviewed_recovery_schema','sf_history_reader','EXECUTE'),
  (false,false,'schema','sf_history_audit','USAGE'),
  (false,false,'relation.records','sf_history_audit','SELECT'),
  (false,false,'relation.batch','sf_history_audit','SELECT'),
  (false,true,'schema','sf_history_review','USAGE'),
  (false,true,'relation.shape','sf_history_review','SELECT'),
  (false,true,'relation.records','sf_history_review','INSERT'),
  (false,true,'relation.batch','sf_history_review','INSERT')
), inventory as (
  -- Even after the temporary permissions disappear, the same objects
  -- must exist. A change in one name must not be hidden by the count.
  select distinct a.object from allowed a join boundary b using(source)
), expected as (
  select a.object,r.oid as grantee,a.privilege_type,false as is_grantable
  from allowed a join dedicated r on r.rolname=a.grantee
  join boundary b on b.source=a.source and (not b.closed or not a.temporary)
)
select current_database() in ('sf_history','sf_restore','sf_archive')
  and inet_server_addr() is null and current_setting('listen_addresses')=''
  and (select count(*) from dedicated)=4
  and not exists(select from dedicated r where r.rolsuper or r.rolbypassrls or r.rolinherit
    or r.rolcreaterole or r.rolcreatedb or r.rolreplication
    or exists(select from pg_auth_members m where r.oid in (m.roleid,m.member)))
  and exists(select from boundary b where
    not exists((select object from objects except all table inventory)
      union all (table inventory except all select object from objects))
    and not exists(select from objects o where o.owner<>case
      when b.source and o.object<>'schema' then 'sf_mask_owner'::regrole::oid else b.nspowner end)
    and not exists(select from dedicated r where
      (r.rolname='sf_mask_owner' and r.rolcanlogin)
      or (r.rolname='sf_history_audit' and not r.rolcanlogin)
      or (r.rolname=case when b.source then 'sf_history_reader' else 'sf_history_review' end
        and r.rolcanlogin=b.closed)))
  and not exists(select from boundary b join pg_class c on c.relnamespace=b.namespace
    join pg_attribute a on a.attrelid=c.oid cross join lateral aclexplode(a.attacl) acl)
  and not exists((table actual except all table expected) union all (table expected except all table actual))
  as history_access_ok
\gset
\if :history_access_ok
\else
  do $$ begin raise exception 'Unexpected private history access'; end $$;
\endif
\unset history_access_ok
\unset history_closed
