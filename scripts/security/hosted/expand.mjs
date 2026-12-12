// Render reviewed staging-only sections. Fail closed on marker drift.
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8').trim();
function between(file,start,end) {
  const raw=read(file);
  if(raw.split(start).length!==2 || (end && raw.split(end).length!==2)) throw Error('Check '+file);
  const chunk=raw.slice(raw.indexOf(start),end?raw.indexOf(end):undefined);
  if(!chunk) throw Error('Section order '+file);
  return chunk;
}
const staging='../staging/', migrations='../../../supabase/migrations/';
const notes=staging+'workspace.sql';
const original=between(staging+'identity.sql','create or replace function sitefinder_authz.is_tenant_member');
const workers=between(staging+'research.sql','create table public.research_workers')
  .replace('alter table public.tenant_members',`
insert into sitefinder_authz.principals select distinct user_id,'member' from public.tenant_members;
alter table public.tenant_members`);
const sql=[
  read('boundaries.sql'),
  original.replace('select exists','select sitefinder_authz.session_current() and exists'),
  between(migrations+'20260728185448_add_research_agent_control_room.sql','create table public.research_runs',
    'grant select on public.research_runs'),
  between(migrations+'20260729203556_enforce_research_candidate_approval.sql','alter table public.research_candidates','-- A later worker retry'),
  read(migrations+'20260730103000_add_licensed_research_email_status.sql'),
  ...['research_runs','research_tasks','research_events','research_candidates'].map(t=>`
    alter table public.${t} add column tenant_id uuid not null references public.tenants(id);
    revoke all on public.${t} from service_role;
    grant select on public.${t} to authenticated;`),
  between(notes,'alter table public.research_runs add unique','create index on public.outreach_communications'),
  between(staging+'research-actions.sql','create table sitefinder_authz.research_targets')
    .replace('if not sitefinder_authz.active_account(actor)','if not sitefinder_authz.session_current() or not sitefinder_authz.active_account(actor)'),
  workers.replace('and (select sitefinder_authz.active_caller())','and (select sitefinder_authz.active_caller()) and (select sitefinder_authz.session_current())')
    .replaceAll('using (tenant_id = (select tenant_id from public.research_workers)\n    and sitefinder_authz.worker_eligible(tenant_id,id));',
      'using (sitefinder_authz.is_tenant_member(tenant_id) or (tenant_id = (select tenant_id from public.research_workers) and sitefinder_authz.worker_eligible(tenant_id,id)));')
    .replace('using (tenant_id = (select tenant_id from public.research_workers)\n    and sitefinder_authz.worker_eligible(tenant_id,run_id));',
      'using (sitefinder_authz.is_tenant_member(tenant_id) or (tenant_id = (select tenant_id from public.research_workers) and sitefinder_authz.worker_eligible(tenant_id,run_id)));'),
  `create policy read_events on public.research_events for select to authenticated using (sitefinder_authz.is_tenant_member(tenant_id));
   create policy read_candidates on public.research_candidates for select to authenticated using (sitefinder_authz.is_tenant_member(tenant_id));
   insert into sitefinder_authz.research_targets(tenant_id,company_id,company_name,domain)
    values ('20000000-0000-4000-8000-000000000001','same','Alder','alder.test'),
           ('20000000-0000-4000-8000-000000000002','same','Birch','birch.test');
   notify pgrst,'reload schema';`
].join('\n');
if(/\b(?:cron|net|http|vault)\.|create extension|create role|insert into auth\./i.test(sql)
  || sql.split('sitefinder_authz.session_current()').length!==7
  || sql.split('using (sitefinder_authz.is_tenant_member(tenant_id) or').length!==3) throw Error('Review rendered SQL');
console.log(sql);
