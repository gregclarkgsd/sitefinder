-- Included in rollback-only isolation.sql. Metadata, never provider secrets.
do $$
begin
  if current_database() not in ('sf_ci','sf_restore','sf_stage') or inet_server_addr() is not null
    or current_setting('listen_addresses') <> '' or exists(select from auth.users)
    then raise exception 'Empty offline staging only'; end if;
end $$;

create table sitefinder_authz.provider_accounts (
  tenant_id uuid not null references public.tenants(id),
  provider text not null check(provider in ('gmail','attio')),
  account text not null check(account=lower(btrim(account)) and account<>''),
  enabled boolean not null default false,
  primary key(tenant_id,provider,account),
  unique(provider,account)
);
alter table sitefinder_authz.provider_accounts enable row level security;
create unique index one_attio_workspace on sitefinder_authz.provider_accounts(tenant_id)
  where provider='attio' and enabled;
revoke all on sitefinder_authz.provider_accounts from public,anon,authenticated,service_role;

alter table sitefinder_authz.provider_accounts add column generation uuid not null default gen_random_uuid();
create function sitefinder_authz.rotate_provider_generation()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  new.generation:=gen_random_uuid();
  return new;
end $$;
revoke all on function sitefinder_authz.rotate_provider_generation() from public,anon,authenticated,service_role;
create trigger rotate_provider before update on sitefinder_authz.provider_accounts
  for each row execute function sitefinder_authz.rotate_provider_generation();

-- The same provider record ID need not refer to the same account.
-- Prevent links surviving a change of workspace without a fresh handoff.
alter table public.attio_sync_links
  add column attio_account text,
  add column provider text generated always as ('attio'::text) stored,
  add foreign key(tenant_id,provider,attio_account)
    references sitefinder_authz.provider_accounts(tenant_id,provider,account),
  add check (attio_record_id is null or attio_account is not null);
alter table public.outreach_mailbox_state
  add column provider text generated always as ('gmail'::text) stored,
  add foreign key(tenant_id,provider,mailbox_email)
    references sitefinder_authz.provider_accounts(tenant_id,provider,account);

-- Same boundary whitespace as the register and recovery projection.
-- Compare historical evidence tolerantly, but never repair a new recipient.
create function sitefinder_authz.contact_key(address text)
returns text language sql immutable strict security invoker set search_path='' as $$
  select lower(btrim(address,U&'\0009\000a\000b\000c\000d\0020\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\2028\2029\202f\205f\3000\feff'))
$$;
revoke all on function sitefinder_authz.contact_key(text) from public,anon,authenticated,service_role;

-- Diagnostic only. No outbox entry, approval, secret lookup or send.
-- Check current membership for BOTH the caller and the original approver.
-- Internal helper returns only the target provider, account and SHA-256
-- digest of reviewed state; callers cannot supply an arbitrary actor.
create function sitefinder_authz.handoff_context(t uuid, lead uuid, actor uuid)
returns table(provider text, account text, digest bytea)
language sql stable security invoker set search_path='' set timezone='UTC' as $$
  with eligible as (
    select l as item, p as project, crm.account as crm_account, crm.generation as crm_generation,
      (select generation from sitefinder_authz.provider_accounts g where g.tenant_id=t
         and g.provider='gmail' and g.account=lower(l.sender_email) and g.enabled) as sender_generation, case
      when l.attio_record_id is null and l.attio_project_record_id is null
        and l.attio_company_record_id is null and l.attio_person_record_id is null
        and l.attio_synced_at is null and l.attio_sync_error is null
        and not exists(select from public.attio_sync_links x
          where x.tenant_id=t and x.project_id=l.project_id and x.entity_type='project')
        then 'attio'
      when l.attio_synced_at is not null and l.attio_sync_error is null
        and l.attio_record_id=l.attio_project_record_id
        and exists(select from public.attio_sync_links x
          where x.tenant_id=t and x.project_id=l.project_id and x.entity_type='project'
          and x.attio_account=crm.account and x.sync_status='synced'
          and x.attio_record_id=l.attio_record_id and btrim(x.attio_record_id)<>'')
        and exists(select from sitefinder_authz.provider_accounts g
          join public.outreach_mailbox_state m on m.tenant_id=g.tenant_id and m.mailbox_email=g.account
          where g.tenant_id=t and g.provider='gmail' and g.enabled and g.account=lower(l.sender_email)
            and m.is_active and m.connected_at is not null)
        and l.email_subject !~ '[[:cntrl:]]' and btrim(l.email_subject)<>'' and btrim(l.email_body)<>''
        then 'gmail'
    end as action
    from public.outreach_leads l
    join public.ccs_projects p on p.tenant_id=t and p.project_id=l.project_id
    join sitefinder_authz.provider_accounts crm on crm.tenant_id=t and crm.provider='attio' and crm.enabled
    join public.tenant_members a on a.tenant_id=t and a.user_id=l.approved_by and a.role in ('admin','member')
    where actor=a.user_id and sitefinder_authz.active_account(actor)
      and l.tenant_id=t and l.id=lead and l.status='approved' and isfinite(l.approved_at) and l.approved_at<=now()
      and p.is_active and p.site_closed is false and p.outreach_disposition='open'
      and l.sent_at is null and l.send_claimed_at is null and l.gmail_message_id is null and l.gmail_thread_id is null
      and l.gmail_rfc_message_id is null and l.follow_up_step=0 and l.next_follow_up_at is null
      and l.reply_message_id is null and l.reply_outcome is null and l.send_error is null
      and l.last_reply_at is null and l.last_bounce_at is null and l.last_unsubscribe_at is null
      and l.recipient_email ~ '^[^@[:space:][:cntrl:],;<>]+@[^@[:space:][:cntrl:],;<>]+$'
      and lower(l.recipient_email)=sitefinder_authz.contact_key(l.recipient_email)
      and not exists(select from public.outreach_reply_outcomes o
        where o.tenant_id=t and o.outreach_lead_id=lead)
      and not exists(select from public.outreach_suppressions s where s.tenant_id=t
        and sitefinder_authz.contact_key(s.email)=lower(l.recipient_email))
      -- A lead may be the only surviving evidence of prior activity.
      -- Undated or uncertain delivery requires reconciliation, not a retry.
      and not exists(select from public.outreach_leads old where old.tenant_id=t and old.id<>l.id
        and sitefinder_authz.contact_key(old.recipient_email)=lower(l.recipient_email)
        and (old.status in ('suppressed','sending','reconciliation_required','failed','bounced','queued','reviewing')
          -- Two recorded approvals can compete under the existing recipient
          -- lock. An approval label alone is not a reviewed contender.
          or (old.status='approved' and (old.approved_by is null or old.approved_at is null
            or not isfinite(old.approved_at) or old.approved_at>now()
            or lower(old.recipient_email)<>sitefinder_authz.contact_key(old.recipient_email)))
          or old.last_unsubscribe_at is not null or old.last_bounce_at is not null
          or old.send_claimed_at is not null or old.send_error is not null
          or old.status='followup_due' or old.next_follow_up_at is not null
          -- Only a completed, consistent history can age out on another job.
          or (old.sent_at is null and (old.status in ('sent','replied') or old.follow_up_step<>0
            or old.gmail_message_id is not null or old.gmail_thread_id is not null
            or old.gmail_rfc_message_id is not null or old.last_reply_at is not null))
          or (old.sent_at is not null and (old.status not in ('sent','replied') or not isfinite(old.sent_at)
            or coalesce(sitefinder_authz.contact_key(old.gmail_message_id),'')=''
            or old.project_id=l.project_id or old.sent_at>=now()-interval '24 hours'))
          or (old.status='replied' and (old.last_reply_at is null or not isfinite(old.last_reply_at)
            or old.last_reply_at<old.sent_at or old.last_reply_at>=now()-interval '24 hours'))
          or (old.status<>'replied' and (old.last_reply_at is not null
            or old.reply_message_id is not null or old.reply_outcome is not null
            or exists(select from public.outreach_reply_outcomes o
              where o.tenant_id=t and o.outreach_lead_id=old.id)))))
      -- Do not age an outstanding enquiry on a different job out like a send.
      and not exists(select from public.outreach_communications c where c.tenant_id=t
        and c.project_id is distinct from l.project_id and c.channel='email' and c.direction='outbound'
        and c.status in ('draft','approved','queued')
        and sitefinder_authz.contact_key(c.recipient_email)=lower(l.recipient_email))
      and not exists(select from public.outreach_communications c where c.tenant_id=t
        and ((c.direction='outbound' and c.status in ('sent','delivered','replied','bounced')
            and sitefinder_authz.contact_key(c.recipient_email)=lower(l.recipient_email))
          or (c.direction='inbound' and c.channel='email' and c.status in ('received','replied')
            and sitefinder_authz.contact_key(c.sender_email)=lower(l.recipient_email)))
        and (c.project_id=l.project_id or c.occurred_at>=now()-interval '24 hours'
          or c.occurred_at is null or not isfinite(c.occurred_at)))
  )
  select action, case when action='gmail' then lower((item).sender_email) else crm_account end,
    sha256(convert_to(jsonb_build_array(item,project,crm_account,crm_generation,sender_generation,action)::text,'UTF8'))
  from eligible where action is not null
$$;
revoke all on function sitefinder_authz.handoff_context(uuid,uuid,uuid)
  from public,anon,authenticated,service_role;

create function sitefinder_authz.preview_handoff(t uuid, lead uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce((select 'preview_'||h.provider
    from sitefinder_authz.handoff_context(t,lead,auth.uid()) h),'blocked')
$$;
revoke all on function sitefinder_authz.preview_handoff(uuid,uuid) from public,anon,service_role;
grant execute on function sitefinder_authz.preview_handoff(uuid,uuid) to authenticated;
