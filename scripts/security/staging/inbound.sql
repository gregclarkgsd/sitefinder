-- Offline only. The simulated mailbox reader cannot send, list leads,
-- choose an actor or provide any database IDs. No message body retained.
do $$ begin
  if current_database() not in ('sf_restore','sf_stage','sf_ci') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from auth.users)
    then raise exception 'Empty offline staging only'; end if;
end $$;
create table sitefinder_authz.mail_readers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kind text generated always as ('inbound'::text) stored,
  tenant_id uuid not null,
  provider text generated always as ('gmail'::text) stored,
  account text not null,
  generation uuid not null,
  expires_at timestamptz not null check(isfinite(expires_at)),
  unique(tenant_id,account),
  foreign key(tenant_id,provider,account) references sitefinder_authz.provider_accounts(tenant_id,provider,account),
  foreign key(user_id,kind) references sitefinder_authz.principals(user_id,kind)
);
create trigger register_reader before insert on sitefinder_authz.mail_readers
  for each row execute function sitefinder_authz.register_principal('inbound');
alter table sitefinder_authz.mail_readers enable row level security;
revoke all on sitefinder_authz.mail_readers from public,anon,authenticated,service_role;
alter table public.outreach_communications add column inbound_kind text
  check(inbound_kind in ('opt_out','reply'));
create unique index inbound_message on public.outreach_communications(tenant_id,lower(recipient_email),provider_message_id)
  where direction='inbound' and provider='gmail' and provider_message_id is not null;

-- Caller must supply the verified Google mailbox and the canonical author
-- from its provider response. Unknown / ambiguous threads must be reviewed.
create function sitefinder_authz.record_reply(mailbox text, thread_key text, message_key text,
  author text, outcome text)
returns text language plpgsql security definer set search_path='' as $$
declare
  reader sitefinder_authz.mail_readers%rowtype;
  item public.outreach_leads%rowtype;
  recorded timestamptz;
begin
  if outcome is null or outcome not in ('reply','opt_out')
    or thread_key is null or thread_key !~ '^[A-Za-z0-9_-]{1,128}$'
    or message_key is null or message_key !~ '^[A-Za-z0-9_-]{1,128}$'
    or author is null or author !~ '^[^@[:space:][:cntrl:],;<>]+@[^@[:space:][:cntrl:],;<>]+$'
    or not sitefinder_authz.active_account(auth.uid()) then return 'hold'; end if;
  select r.* into reader from sitefinder_authz.mail_readers r
    join sitefinder_authz.provider_accounts p on p.tenant_id=r.tenant_id and p.provider=r.provider
      and p.account=r.account and p.generation=r.generation and p.enabled
    join public.outreach_mailbox_state m on m.tenant_id=r.tenant_id and m.mailbox_email=r.account
      and m.is_active and isfinite(m.connected_at) and m.connected_at<=clock_timestamp()
    where r.user_id=auth.uid() and r.expires_at>clock_timestamp() and r.account=lower(mailbox) for share;
  if not found then return 'hold'; end if;
  begin
    select * into strict item from public.outreach_leads l where l.tenant_id=reader.tenant_id
      and lower(l.sender_email)=reader.account and l.gmail_thread_id=thread_key for update;
  exception when no_data_found or too_many_rows then return 'hold'; end;
  -- A known original thread can receive an opt-out during an unresolved
  -- follow-up. Preserve the reservation and uncertainty, never turn a
  -- stop into a delivery receipt, positive reply or permission to retry.
  if lower(item.recipient_email) is distinct from lower(author) then return 'hold'; end if;
  perform sitefinder_authz.contact_lock(reader.tenant_id,author);
  recorded:=clock_timestamp();
  if reader.expires_at<=recorded then return 'hold'; end if;
  if item.sent_at is null or not isfinite(item.sent_at) or item.sent_at>recorded
    or nullif(sitefinder_authz.contact_key(item.gmail_message_id),'') is null
    or item.status not in ('sent','followup_due','replied','suppressed','bounced','sending','reconciliation_required')
    then
    -- Exact buyer and unique thread but incomplete send history. Honour
    -- the stop independently; do not attribute a reply or close review.
    if outcome='opt_out' then
      insert into public.outreach_suppressions(tenant_id,email,reason,source)
        values(reader.tenant_id,lower(author),'Recipient requested no further contact','gmail-reply')
        on conflict(tenant_id,email) do nothing;
    end if;
    return 'hold';
  end if;
  insert into public.outreach_communications(tenant_id,project_id,outreach_lead_id,direction,channel,status,
    sender_email,recipient_email,provider,provider_message_id,occurred_at,inbound_kind)
    values(reader.tenant_id,item.project_id,item.id,'inbound','email','received',
      lower(author),reader.account,'gmail',message_key,recorded,outcome)
    on conflict do nothing;
  if not found then
    if exists(select from public.outreach_communications c where c.tenant_id=reader.tenant_id
      and c.outreach_lead_id=item.id and c.direction='inbound' and c.provider='gmail'
      and c.recipient_email=reader.account and c.sender_email=lower(author)
      and c.provider_message_id=message_key and c.inbound_kind=outcome)
      then return 'duplicate'; end if;
    return 'hold';
  end if;
  if outcome='opt_out' then
    insert into public.outreach_suppressions(tenant_id,email,reason,source)
      values(reader.tenant_id,lower(author),'Recipient requested no further contact','gmail-reply')
      on conflict(tenant_id,email) do nothing;
  end if;
  update public.outreach_leads set
    status=case when status in ('sending','reconciliation_required') then status
      when outcome='opt_out' then 'suppressed' when status in ('sent','followup_due') then 'replied' else status end,
    follow_up_enabled=false,next_follow_up_at=null,updated_at=recorded,
    last_reply_at=case when outcome='reply' then recorded else last_reply_at end,reply_message_id=message_key,
    last_unsubscribe_at=case when outcome='opt_out' then recorded else last_unsubscribe_at end
    where tenant_id=reader.tenant_id and id=item.id;
  return 'recorded';
end $$;
revoke all on function sitefinder_authz.record_reply(text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function sitefinder_authz.record_reply(text,text,text,text,text) to authenticated;
