begin;
do $check$
begin
  if exists (select from auth.users) or exists (select from cron.job)
    or exists (select from public.ccs_projects) or exists (select from public.ccs_sync_runs)
    or exists (select from public.outreach_leads) then
    raise exception 'Expected a disposable empty database';
  end if;
end
$check$;
set local role service_role;
insert into public.ccs_sync_runs (status) values ('running') returning id;
insert into public.ccs_projects (project_id,project_name,payload_hash,marker_email,discovered_after_baseline)
values ('sf-ci-42','Synthetic 42','synthetic','test@example.invalid',true)
on conflict (project_id) do update set payload_hash=excluded.payload_hash;
insert into public.ccs_project_schedule (project_id,is_active) values ('sf-ci-42',true)
on conflict (project_id) do update set is_active=excluded.is_active;
update public.ccs_sync_runs set status='completed',completed_at=now() where status='running';
-- Replay the same ID through the update path; never queue a second message.
insert into public.ccs_projects (project_id,project_name,payload_hash,marker_email,discovered_after_baseline)
values ('sf-ci-42','Synthetic 42','updated','test@example.invalid',true)
on conflict (project_id) do update set payload_hash=excluded.payload_hash;
update public.ccs_project_schedule set is_active=false where project_id='sf-ci-42';
do $proof$
begin
  if not exists (select from public.ccs_projects where project_id='sf-ci-42' and payload_hash='updated')
    or not exists (select from public.ccs_project_schedule where project_id='sf-ci-42' and not is_active)
    or (select count(*) from public.outreach_leads)<>1
    or not exists (select from public.outreach_leads where project_id='sf-ci-42' and status='queued')
    or exists(select from public.outreach_communications)
    or (select count(*) from public.ccs_sync_runs where status='completed')<>1 then
    raise exception 'Unexpected synthetic import result';
  end if;
end
$proof$;
rollback;
do $clean$
begin
  if exists (select from public.ccs_projects) or exists (select from public.ccs_sync_runs)
    or exists (select from public.ccs_project_schedule) or exists (select from public.outreach_leads)
    or exists (select from public.outreach_communications) or exists (select from cron.job) then
    raise exception 'Unexpected state after import rollback';
  end if;
end
$clean$;
