-- Replace only the three reviewed IDs of auto-confirmed synthetic users.
-- An unrelated user, extra membership or existing seed aborts the transaction.
do $$
declare
  a uuid := '20000000-0000-4000-8000-000000000001';
  b uuid := '20000000-0000-4000-8000-000000000002';
  first_user uuid := '{alpha}';
  second_user uuid := '{beta}';
  observer uuid := '{viewer}';
begin
  if (select count(*) from auth.users)<>3
    or (select count(*) from auth.users where id in(first_user,second_user,observer)
      and email like '%@example.test' and email_confirmed_at is not null and not is_anonymous)<>3
    or exists(select from public.tenants) or exists(select from public.ccs_projects)
    then raise exception 'Expected exactly three confirmed synthetic identities and no tenant data';
  end if;
  insert into public.tenants(id,name,slug) values
    (a,'Alder Finishes (synthetic)','alder-test'),(b,'Birch Roofing (synthetic)','birch-test');
  insert into public.tenant_members(tenant_id,user_id,role) values
    (a,first_user,'admin'),(b,second_user,'admin'),(a,observer,'viewer'),(b,observer,'viewer');
  insert into public.ccs_projects(tenant_id,project_id,project_name,source_data,detail_data)
    select t,'42',n,jsonb_build_object('Name',n,'MainContractor',c,'LaId',place),
      jsonb_build_object('Name',n,'MainContractor',c)
      from (values (a,'Alder Mill','Alder Finishes','London'),(b,'Birch Hall','Birch Roofing','Leeds')) f(t,n,c,place);
  insert into public.project_notes(tenant_id,project_id,project_name,note,updated_by) values
    (a,'42','Alder Mill','Alder review',first_user),(b,'42','Birch Hall','Birch review',second_user);
end $$;
