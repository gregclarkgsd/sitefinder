-- Rehearsal only. Not a deployable migration. Require an isolated DB with
-- no client data. Frozen programme snapshot, pre-send audit, raw sync history
-- and public schedule are quarantined; no app reads or sends in this exercise.
do $$
declare
  t text;
  p record;
  scoped text[] := array[
    'ccs_projects','ccs_project_enrichment','attio_sync_links',
    'saved_projects','project_notes','project_tasks','lead_tracking',
    'research_runs','research_tasks','research_candidates','research_events',
    'outreach_leads','outreach_communications','outreach_suppressions',
    'outreach_mailbox_state','outreach_reply_outcomes','outreach_oauth_states'
  ];
begin
  if current_database() not in ('sf_restore','sf_stage','sf_ci')
    or inet_server_addr() is not null or current_setting('listen_addresses') <> ''
    or exists (select from pg_extension where extname in ('pg_net','pg_cron'))
    or exists (select from auth.users) or exists (select from public.tenants) then
    raise exception 'Use a blank offline staging database';
  end if;
  foreach t in array scoped loop
    -- No implicit ownership assignment, including for the first customer.
    execute format('alter table public.%I add column tenant_id uuid not null references public.tenants(id)',t);
  end loop;
  foreach t in array scoped || array['ccs_sync_runs','ccs_project_schedule',
                                     'phase3_presend_checks','outreach_programme_snapshot'] loop
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    for p in select policyname from pg_policies where schemaname='public' and tablename=t loop
      execute format('drop policy %I on public.%I',p.policyname,t);
    end loop;
    if t=any(scoped) and t not in ('outreach_mailbox_state','outreach_oauth_states') then
      execute format('grant select on public.%I to authenticated',t);
      execute format('create policy workspace_read on public.%I for select to authenticated
        using (sitefinder_authz.is_tenant_member(tenant_id))', t);
    end if;
  end loop;
end $$;

-- Global sender and automatic project enqueue are incompatible with tenancy.
alter table public.ccs_projects disable trigger queue_new_ccs_project_for_outreach;
revoke execute on function public.phase3_presend_check(uuid[],text,boolean,text,integer)
  from public,anon,authenticated,service_role;
revoke all on all tables in schema public from service_role;
revoke all on all sequences in schema public from anon,authenticated,service_role;
alter table public.outreach_communications drop constraint outreach_communications_project_id_fkey;
alter table public.outreach_leads drop constraint outreach_leads_project_id_fkey;
alter table public.outreach_reply_outcomes drop constraint outreach_reply_outcomes_project_id_fkey;
alter table public.ccs_project_enrichment drop constraint ccs_project_enrichment_project_id_fkey;
alter table public.attio_sync_links drop constraint attio_sync_links_project_id_fkey;
alter table public.ccs_projects drop constraint ccs_projects_pkey,
  add primary key(tenant_id,project_id);
alter table public.saved_projects drop constraint saved_projects_pkey, add primary key(tenant_id,project_id);
alter table public.project_notes drop constraint project_notes_pkey, add primary key(tenant_id,project_id);
alter table public.lead_tracking drop constraint lead_tracking_pkey, add primary key(tenant_id,project_id);
alter table public.ccs_project_enrichment drop constraint ccs_project_enrichment_pkey, add primary key(tenant_id,project_id);
alter table public.saved_projects add foreign key (tenant_id,project_id)
  references public.ccs_projects(tenant_id,project_id) on delete restrict;
alter table public.project_notes add foreign key (tenant_id,project_id)
  references public.ccs_projects(tenant_id,project_id) on delete restrict;
alter table public.project_tasks add foreign key (tenant_id,project_id)
  references public.ccs_projects(tenant_id,project_id) on delete restrict;
alter table public.lead_tracking add foreign key (tenant_id,project_id)
  references public.ccs_projects(tenant_id,project_id) on delete restrict;
alter table public.ccs_project_enrichment add foreign key (tenant_id,project_id)
  references public.ccs_projects(tenant_id,project_id) on delete restrict;
alter table public.outreach_communications add foreign key (tenant_id,project_id)
  references public.ccs_projects(tenant_id,project_id) on delete set null (project_id);
alter table public.outreach_leads add foreign key (tenant_id,project_id)
  references public.ccs_projects(tenant_id,project_id) on delete restrict;
alter table public.outreach_reply_outcomes add foreign key (tenant_id,project_id)
  references public.ccs_projects(tenant_id,project_id) on delete restrict;
alter table public.attio_sync_links add foreign key (tenant_id,project_id)
  references public.ccs_projects(tenant_id,project_id) on delete restrict;

alter table public.attio_sync_links drop constraint attio_sync_links_entity_type_source_key_key,
  add unique(tenant_id,entity_type,source_key);
alter table public.outreach_mailbox_state drop constraint outreach_mailbox_state_pkey,
  add primary key(tenant_id,mailbox_email);
alter table public.outreach_reply_outcomes drop constraint outreach_reply_outcomes_provider_message_id_key,
  add unique(tenant_id,provider_message_id);
drop index public.outreach_leads_project_recipient_key;
create unique index outreach_leads_project_recipient_key
  on public.outreach_leads(tenant_id,project_id,lower(recipient_email));
drop index public.outreach_suppressions_email_idx;
create unique index outreach_suppressions_email_idx on public.outreach_suppressions(tenant_id,email);
drop index public.outreach_communications_provider_message_mailbox_idx;
create unique index outreach_communications_provider_message_mailbox_idx
  on public.outreach_communications(tenant_id,provider,provider_message_id,lower(sender_email),lower(recipient_email))
  where provider_message_id is not null and sender_email is not null and recipient_email is not null;

alter table public.outreach_leads add unique(tenant_id,id,project_id);
alter table public.outreach_communications
  drop constraint outreach_communications_outreach_lead_id_fkey,
  add check (outreach_lead_id is null or project_id is not null),
  add foreign key (tenant_id,outreach_lead_id,project_id)
  references public.outreach_leads(tenant_id,id,project_id) on delete set null (outreach_lead_id);
alter table public.outreach_reply_outcomes
  drop constraint outreach_reply_outcomes_outreach_lead_id_fkey,
  add foreign key (tenant_id,outreach_lead_id,project_id)
  references public.outreach_leads(tenant_id,id,project_id) on delete restrict;

alter table public.research_runs add unique (tenant_id,id);
alter table public.research_tasks drop constraint research_tasks_run_id_fkey,
  add foreign key (tenant_id,run_id) references public.research_runs(tenant_id,id) on delete cascade,
  add unique (tenant_id,run_id,id);
alter table public.research_events drop constraint research_events_run_id_fkey,
  drop constraint research_events_task_id_fkey,
  add foreign key (tenant_id,run_id) references public.research_runs(tenant_id,id) on delete cascade,
  add foreign key (tenant_id,run_id,task_id) references public.research_tasks(tenant_id,run_id,id) on delete cascade;
alter table public.research_candidates drop constraint research_candidates_run_id_fkey,
  drop constraint research_candidates_task_id_fkey,
  add foreign key (tenant_id,run_id,task_id) references public.research_tasks(tenant_id,run_id,id) on delete cascade;
create index on public.research_candidates(tenant_id,run_id,task_id);
create index on public.research_events(tenant_id,run_id,task_id);
create index on public.outreach_communications(tenant_id,outreach_lead_id,project_id);
create index on public.project_tasks(tenant_id,project_id);
create index on public.outreach_oauth_states(tenant_id);

-- No actor or tenant remapping, even for users with two writable workspaces.
-- App mutations other than project notes stay gated pending workflow review.
grant insert(tenant_id,project_id,project_name,note,updated_by),
  update(note,updated_by), delete on public.project_notes to authenticated;
create policy edit_notes on public.project_notes for all to authenticated
  using (sitefinder_authz.is_tenant_member(tenant_id,'member'))
  with check (sitefinder_authz.is_tenant_member(tenant_id,'member')
              and updated_by=(select auth.uid()));
