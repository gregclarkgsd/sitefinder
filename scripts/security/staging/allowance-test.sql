-- Only inside the offline race fixture. Outstanding work is not released
-- at midnight or by ageing an unknown provider outcome.
begin;
set local statement_timeout='5s';
do $$
declare
  t uuid:='20000000-0000-4000-8000-000000000001';
  waiting uuid;
  winner uuid;
  scenario text;
  attempt uuid;
begin
  if current_database()<>'sf_ci' or inet_server_addr() is not null or current_setting('listen_addresses')<>''
    then raise exception 'Offline race fixture only'; end if;
  select lead_id into strict winner from sitefinder_authz.handoffs
    where tenant_id=t and project_id not in ('1','2') and state='claimed';
  select lead_id into waiting from sitefinder_authz.handoffs
    where tenant_id=t and project_id not in ('1','2') and state='blocked' order by project_id limit 1;
  if waiting is null then raise exception 'Expected a blocked contender'; end if;
  foreach scenario in array array['claimed','uncertain','confirmed','expired'] loop
    begin
      -- Rewind only this simulated race. No real retry / automatic requeue.
      update sitefinder_authz.handoffs set state='queued' where tenant_id=t and lead_id=waiting;
      update sitefinder_authz.handoffs set claimed_at=now()-interval '3 days',
        state=case when scenario='expired' then 'confirmed' else scenario end,
        confirmed_at=case when scenario='expired' then now()-interval '25 hours'
                          when scenario='confirmed' then now()-interval '23 hours' end,
        receipt=case when scenario in ('expired','confirmed') then 'fictional' end
        where tenant_id=t and lead_id=winner;
      set local role authenticated;
      set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000001"}';
      attempt:=sitefinder_authz.claim_handoff(t,waiting,'gmail');
      if (attempt is not null)<>(scenario='expired') then raise exception 'Unexpected capacity for %',scenario; end if;
      raise exception using errcode='ZX001',message='Undo simulated outcome';
    exception when sqlstate 'ZX001' then null;
    end;
  end loop;
end $$;
rollback;
\echo Mailbox capacity: unresolved claims held, only an aged confirmation freed a slot
