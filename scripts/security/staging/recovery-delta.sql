-- Dedicated fixture login. The initial import has no discoveries.
select sitefinder_authz.import_ccs(:'team',gen_random_uuid(),now()-interval '2 days',
  '[{"Id":"7000","Name":"Baseline","LaId":"sample"}]') =
  '{"baseline":true,"accepted":1,"new":0,"changed":0,"withheld":0}'::jsonb as ok
\gset
\if :ok
\else
  do $$ begin raise exception 'Invalid recovery baseline'; end $$;
\endif
-- The detail join must reject conflicting aliases even when Id looks valid.
do $$
declare
  team uuid:=case session_user when 'sf_alder_import' then '20000000-0000-4000-8000-000000000001'
    else '20000000-0000-4000-8000-000000000002' end;
  marker jsonb:='{"Id":"7001","Name":"New site","LaId":"sample"}';
  detail jsonb:='{"Id":"7001","SiteClosed":false,"LaId":"sample","SiteManagerFirstName":"Fixture"}';
  bad jsonb;
begin
  for bad in select value from jsonb_array_elements(
    '[{"SiteId":7002},{"SiteID":"site7002"},{"SiteId":null},{"SiteID":[7001]},
      {"error":"unavailable"},{"Error":{"message":"stale"}}]') loop
    begin
      perform sitefinder_authz.import_ccs(team,gen_random_uuid(),now()-interval '36 hours',
        jsonb_build_array(marker||jsonb_build_object('Detail',detail||bad)));
      raise exception 'Conflicting recovery detail accepted';
    exception when raise_exception then
      if sqlerrm<>'CCS site details not accepted' then raise; end if;
    end;
  end loop;
end $$;
select sitefinder_authz.import_ccs(:'team',gen_random_uuid(),now()-interval '1 day',
    :'delta'::jsonb||jsonb_build_object('Id',:'fresh','LaId','sample','Name','Fresh',
      'Detail',jsonb_build_object('Id',:'fresh','SiteId',:fresh,'SiteID','site'||:'fresh',
        'SiteClosed',false,'LaId','sample'))) =
  jsonb_build_object('baseline',false,'accepted',1,'new',1,'changed',0,'withheld',:expected) as ok
\gset
\if :ok
\else
  do $$ begin raise exception 'Recovery delta mismatch'; end $$;
\endif
