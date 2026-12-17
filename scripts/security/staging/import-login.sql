-- Included once per dedicated session by import-recovery.sql.
do $$
declare
  alder boolean:=session_user='sf_alder_import';
  a uuid:='20000000-0000-4000-8000-000000000001';
  b uuid:='20000000-0000-4000-8000-000000000002';
  team uuid:=case when alder then a else b end;
  delta jsonb:='[{"Id":"site42","LaId":"sample","Name":"North"},
    {"Id":"43","LaId":"sample","Name":"South"},{"Id":"1","Name":"Updated","LaId":"sample"}]';
  held jsonb:=delta->(case when alder then 0 else 1 end);
  result jsonb;
begin
  begin
    perform sitefinder_authz.import_ccs(case when alder then b else a end,gen_random_uuid(),now(),delta);
    raise exception 'Foreign workspace accepted';
  exception when insufficient_privilege then
    if sqlerrm<>'No current source rights' then raise; end if;
  end;
  result:=sitefinder_authz.import_ccs(team,gen_random_uuid(),now()-interval '3 days',
    '[{"Id":"1","Name":"Baseline","LaId":"sample"}]');
  if result is distinct from '{"baseline":true,"accepted":1,"new":0,"changed":0,"withheld":0}'::jsonb
    then raise exception 'Baseline mismatch: %',result; end if;
  result:=sitefinder_authz.import_ccs(team,gen_random_uuid(),now()-interval '2 days',delta);
  if result is distinct from '{"baseline":false,"accepted":2,"new":1,"changed":1,"withheld":1}'::jsonb
    then raise exception 'Delta mismatch: %',result; end if;
  delta:=jsonb_set(jsonb_set(delta,'{0,Id}','"42"'),'{1,Id}','"site43"');
  result:=sitefinder_authz.import_ccs(team,gen_random_uuid(),now()-interval '1 day',delta);
  if result is distinct from '{"baseline":false,"accepted":2,"new":0,"changed":0,"withheld":1}'::jsonb
    then raise exception 'Replay mismatch: %',result; end if;
  begin
    perform sitefinder_authz.import_ccs(team,gen_random_uuid(),now(),jsonb_build_array(held));
    raise exception 'All-held batch accepted';
  exception when raise_exception then
    if sqlerrm<>'CCS batch not accepted' then raise; end if;
  end;
  begin
    perform sitefinder_authz.import_ccs(team,gen_random_uuid(),now(),delta||held);
    raise exception 'Duplicate alias accepted';
  exception when raise_exception then
    if sqlerrm<>'Duplicate CCS project' then raise; end if;
  end;
  begin
    perform sitefinder_authz.import_ccs(team,gen_random_uuid(),now(),jsonb_set(delta,'{0,Id}','"042"'));
    raise exception 'Padded alias accepted';
  exception when raise_exception then
    if sqlerrm<>'Invalid or out-of-territory CCS marker' then raise; end if;
  end;
end $$;
