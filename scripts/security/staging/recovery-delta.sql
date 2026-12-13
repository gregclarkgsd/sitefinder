-- Dedicated fixture login. The initial import has no discoveries.
select sitefinder_authz.import_ccs(:'team',gen_random_uuid(),now()-interval '2 days',
  '[{"Id":"7000","Name":"Baseline","LaId":"sample"}]') =
  '{"baseline":true,"accepted":1,"new":0,"changed":0,"withheld":0}'::jsonb as ok
\gset
\if :ok
\else
  do $$ begin raise exception 'Invalid recovery baseline'; end $$;
\endif
select sitefinder_authz.import_ccs(:'team',gen_random_uuid(),now()-interval '1 day',
    :'delta'::jsonb||jsonb_build_object('Id',:'fresh','LaId','sample','Name','Fresh',
      'Detail',jsonb_build_object('Id',:'fresh','SiteClosed',false,'LaId','sample'))) =
  jsonb_build_object('baseline',false,'accepted',1,'new',1,'changed',0,'withheld',:expected) as ok
\gset
\if :ok
\else
  do $$ begin raise exception 'Recovery delta mismatch'; end $$;
\endif
