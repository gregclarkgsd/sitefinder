-- Synthetic dispatch ledger. No provider adapter, network calls or secrets.
do $$
begin
  if current_database() not in ('sf_ci','sf_restore','sf_stage') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from auth.users)
    then raise exception 'Empty offline staging only'; end if;
end $$;

create table sitefinder_authz.dispatchers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kind text generated always as ('handoff'::text) stored,
  tenant_id uuid not null,
  provider text not null,
  account text not null,
  expires_at timestamptz not null check(isfinite(expires_at)),
  binding_id uuid unique not null default gen_random_uuid(),
  foreign key(user_id,kind) references sitefinder_authz.principals(user_id,kind),
  foreign key(tenant_id,provider,account) references sitefinder_authz.provider_accounts(tenant_id,provider,account),
  unique(tenant_id,provider,account)
);
create trigger register_dispatcher before insert on sitefinder_authz.dispatchers
  for each row execute function sitefinder_authz.register_principal('handoff');

create table sitefinder_authz.handoffs (
  tenant_id uuid not null,
  lead_id uuid not null,
  project_id text not null,
  provider text not null,
  account text not null,
  approved_by uuid not null references auth.users(id),
  digest bytea not null,
  recipient_hash bytea not null,
  binding_id uuid not null,
  state text not null default 'queued' check(state in ('queued','claimed','blocked','uncertain','confirmed')),
  claim_id uuid unique,
  claimed_at timestamptz,
  confirmed_at timestamptz,
  receipt text,
  primary key(tenant_id,lead_id,provider),
  foreign key(tenant_id,lead_id,project_id) references public.outreach_leads(tenant_id,id,project_id),
  foreign key(tenant_id,provider,account) references sitefinder_authz.provider_accounts(tenant_id,provider,account),
  check ((state in ('queued','blocked')) = (claim_id is null)),
  check ((state='confirmed') = (confirmed_at is not null)),
  check ((state='confirmed') = (receipt is not null)),
  unique(tenant_id,provider,account,receipt)
);
create index handoff_contact_idx on sitefinder_authz.handoffs(tenant_id,recipient_hash,claimed_at)
  where provider='gmail' and state in ('claimed','uncertain','confirmed');

-- Optional per-workspace mailbox policy. Missing or zero means no dispatch.
-- Count outstanding claims even after 24h: silence isn't a delivery result.
create table sitefinder_authz.mail_allowances (
  tenant_id uuid not null,
  account text not null,
  provider text generated always as ('gmail'::text) stored,
  rolling_limit integer not null check(rolling_limit>=0),
  revision bigint not null default 0,
  primary key(tenant_id,account),
  foreign key(tenant_id,provider,account) references sitefinder_authz.provider_accounts(tenant_id,provider,account)
);
alter table sitefinder_authz.mail_allowances enable row level security;
revoke all on sitefinder_authz.mail_allowances from public,anon,authenticated,service_role;
create index handoff_allowance_idx on sitefinder_authz.handoffs(tenant_id,account,state,confirmed_at)
  where provider='gmail' and state in ('claimed','uncertain','confirmed');

-- Serialize opt-out inserts and claims on a tenant + normalized recipient.
-- Use the same order for inbound history. Advisory locks end on commit.
create function sitefinder_authz.contact_lock(t uuid, email text)
returns void language sql security invoker set search_path='' as $$
  select pg_advisory_xact_lock(hashtextextended(t::text||':'||sitefinder_authz.contact_key(email),83127))
$$;
create function sitefinder_authz.lock_contact_write()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_table_name='outreach_suppressions' then
    perform sitefinder_authz.contact_lock(new.tenant_id,new.email);
  elsif tg_table_name='outreach_leads' then
    perform sitefinder_authz.contact_lock(new.tenant_id,new.recipient_email);
  elsif new.direction='inbound' then
    perform sitefinder_authz.contact_lock(new.tenant_id,new.sender_email);
  elsif new.direction='outbound' then
    perform sitefinder_authz.contact_lock(new.tenant_id,new.recipient_email);
  end if;
  return new;
end $$;
revoke all on function sitefinder_authz.contact_lock(uuid,text),sitefinder_authz.lock_contact_write()
  from public,anon,authenticated,service_role;
create trigger serialize_optout before insert or update on public.outreach_suppressions
  for each row execute function sitefinder_authz.lock_contact_write();
create trigger serialize_history before insert or update on public.outreach_communications
  for each row execute function sitefinder_authz.lock_contact_write();
create trigger serialize_lead_optout before insert or update on public.outreach_leads
  for each row execute function sitefinder_authz.lock_contact_write();

create index handoffs_approver_idx on sitefinder_authz.handoffs(approved_by);
alter table sitefinder_authz.dispatchers enable row level security;
alter table sitefinder_authz.handoffs enable row level security;
revoke all on sitefinder_authz.dispatchers,sitefinder_authz.handoffs from public,anon,authenticated,service_role;

-- Only the original approver may seal the exact state they reviewed.
-- Bind it to the current dispatcher generation, never just an email address.
create function sitefinder_authz.seal_handoff(t uuid, lead uuid, destination text, expected bytea)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not sitefinder_authz.is_tenant_member(t,'member') then return false; end if;
  insert into sitefinder_authz.handoffs(tenant_id,lead_id,project_id,provider,account,approved_by,digest,binding_id,recipient_hash)
    select t,lead,l.project_id,h.provider,h.account,actor,h.digest,d.binding_id,
      sha256(convert_to(t::text||':'||sitefinder_authz.contact_key(l.recipient_email),'UTF8'))
    from sitefinder_authz.handoff_context(t,lead,actor) h
    join public.outreach_leads l on l.id=lead and l.tenant_id=t
    join sitefinder_authz.dispatchers d on d.tenant_id=t and d.provider=h.provider and d.account=h.account
    where h.provider=destination and h.digest=expected and d.expires_at>clock_timestamp()
    on conflict(tenant_id,lead_id,provider) do nothing;
  return found;
end $$;

-- Only the exact bound dispatcher may compete for the claim. Use the lead
-- before the handoff in lock order, then recompute context after acquiring
-- both locks. No provider call takes place in the transaction.
create function sitefinder_authz.claim_handoff(t uuid, lead uuid, destination text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  d sitefinder_authz.dispatchers%rowtype;
  j sitefinder_authz.handoffs%rowtype;
  claim uuid;
  recipient text;
  capacity integer;
begin
  select * into d from sitefinder_authz.dispatchers
    where user_id=auth.uid() and sitefinder_authz.active_account(user_id) and tenant_id=t and provider=destination and expires_at>clock_timestamp()
    for share;
  if not found then return null; end if;
  select recipient_email into recipient from public.outreach_leads where tenant_id=t and id=lead for update;
  if not found then return null; end if;
  select * into j from sitefinder_authz.handoffs
    where tenant_id=t and lead_id=lead and provider=destination and account=d.account
      and binding_id=d.binding_id and state='queued' for update;
  if not found then return null; end if;
  perform sitefinder_authz.contact_lock(t,recipient);
  if destination='gmail' then
    -- Serialize distinct buyers as well as identical recipients. The row
    -- version forces stale repeatable-read transactions to abort rather
    -- than count from an old snapshot. No lock spans an external call.
    update sitefinder_authz.mail_allowances set revision=revision+1
      where tenant_id=t and account=d.account and rolling_limit>0
      returning rolling_limit into capacity;
    if capacity is null or (select count(*) from sitefinder_authz.handoffs prior
        where prior.tenant_id=t and prior.account=d.account and prior.provider='gmail'
          and (prior.state in ('claimed','uncertain') or (prior.state='confirmed'
            and prior.confirmed_at>=clock_timestamp()-interval '24 hours')))>=capacity then
      update sitefinder_authz.handoffs set state='blocked'
        where tenant_id=t and lead_id=lead and provider=destination;
      return null;
    end if;
  end if;
  if d.expires_at<=clock_timestamp() or (destination='gmail' and exists(
      select from sitefinder_authz.handoffs prior where prior.tenant_id=t
        and prior.provider='gmail' and prior.recipient_hash=j.recipient_hash
        and (prior.state in ('claimed','uncertain') or
          (prior.state='confirmed' and prior.confirmed_at>=clock_timestamp()-interval '24 hours'))))
    or not exists(
      select from sitefinder_authz.handoff_context(t,lead,j.approved_by) h
      where h.provider=j.provider and h.account=j.account and h.digest=j.digest) then
    update sitefinder_authz.handoffs set state='blocked'
      where tenant_id=t and lead_id=lead and provider=destination;
    return null;
  end if;
  update sitefinder_authz.handoffs set state='claimed',claim_id=gen_random_uuid(),claimed_at=clock_timestamp()
    where tenant_id=t and lead_id=lead and provider=destination and state='queued'
    returning claim_id into claim;
  return claim;
end $$;

-- An ambiguous response stays quarantined; no automatic release or retry.
-- A late matching receipt is accepted once. Recording it does not send mail
-- or mark the business lead as contacted.
create function sitefinder_authz.finish_handoff(t uuid, claim uuid, evidence text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not sitefinder_authz.active_account(auth.uid()) or evidence is not null and evidence !~ '^[a-zA-Z0-9._:-]{1,200}$'
    then return false; end if;
  update sitefinder_authz.handoffs j
    set state=case when evidence is null then 'uncertain' else 'confirmed' end,receipt=evidence,
      confirmed_at=case when evidence is not null then clock_timestamp() end
    from sitefinder_authz.dispatchers d
    where j.tenant_id=t and j.claim_id=claim and d.user_id=auth.uid() and d.tenant_id=t
      and d.binding_id=j.binding_id and d.provider=j.provider and d.account=j.account
      and d.expires_at>clock_timestamp() and (j.state='claimed' or (j.state='uncertain' and evidence is not null));
  return found;
end $$;

-- Invoker front door for the read-only review screen. No personal data or
-- provider credentials in the response. No API surface for dispatch.
create function sitefinder_authz.review_handoff(t uuid, lead uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('provider',h.provider,'digest',encode(h.digest,'hex'))
    from sitefinder_authz.handoff_context(t,lead,auth.uid()) h
    where not exists(select from sitefinder_authz.handoffs j
      where j.tenant_id=t and j.lead_id=lead and j.provider=h.provider)
$$;
create function public.workspace_handoff_preview(t uuid, lead uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select sitefinder_authz.review_handoff(t,lead)
$$;
revoke all on function sitefinder_authz.seal_handoff(uuid,uuid,text,bytea),
  sitefinder_authz.claim_handoff(uuid,uuid,text),sitefinder_authz.finish_handoff(uuid,uuid,text),
  sitefinder_authz.review_handoff(uuid,uuid),public.workspace_handoff_preview(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function sitefinder_authz.seal_handoff(uuid,uuid,text,bytea),
  sitefinder_authz.claim_handoff(uuid,uuid,text),sitefinder_authz.finish_handoff(uuid,uuid,text),
  sitefinder_authz.review_handoff(uuid,uuid),public.workspace_handoff_preview(uuid,uuid)
  to authenticated;
