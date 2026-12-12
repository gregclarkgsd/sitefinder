-- Only the operator may read the fixture bucket. No direct authenticated downloads.
do $$ begin
  if not exists(select from public.tenants where slug='alder-test')
    or not exists(select from public.tenants where slug='birch-test')
    or exists(select from auth.sessions)
    or not exists(select from pg_policies where schemaname='storage' and tablename='objects'
        and policyname='synthetic_sitefinder_files' and qual like '%sitefinder-phase-zero%')
    then raise exception 'Expected isolated staging baseline'; end if;
end $$;
drop policy synthetic_sitefinder_files on storage.objects;
create index worker_type on public.research_workers(user_id,principal_kind);
create index member_type on public.tenant_members(user_id,principal_kind);
notify pgrst,'reload schema';
