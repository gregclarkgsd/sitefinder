-- Empty offline harness only. Roles stand in for trusted backend adapters.
-- No OAuth code, token, secret or external redirect is accepted or emitted.
do $$ begin
  if current_database() not in ('sf_restore','sf_stage','sf_ci') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from auth.users)
    then raise exception 'Empty offline staging only'; end if;
end $$;

create role sf_callback_test nologin noinherit;
grant usage on schema sitefinder_authz to sf_callback_test;
alter table public.outreach_oauth_states
  add column provider text generated always as ('gmail'::text) stored,
  add column account text not null,
  add column generation uuid not null,
  add column browser_hash bytea not null check(octet_length(browser_hash)=32),
  add constraint callback_destination check(return_to='/settings/mailboxes'),
  add constraint callback_duration check(expires_at>created_at and expires_at<=created_at+interval '5 minutes'),
  add constraint callback_hash check(state_hash ~ '^[a-f0-9]{64}$'),
  add foreign key(tenant_id,provider,account) references sitefinder_authz.provider_accounts(tenant_id,provider,account);
create unique index one_pending_connection on public.outreach_oauth_states(tenant_id,provider,account);

-- Caller is the signed-in admin; state is generated here, browser verifier by
-- the trusted frontend server. The browser verifier is not sent to Google.
create function sitefinder_authz.request_connection(t uuid, mailbox text, browser_digest bytea)
returns text language plpgsql security definer set search_path='' as $$
declare nonce text := gen_random_uuid()::text||gen_random_uuid()::text;
  started timestamptz := clock_timestamp();
begin
  if not sitefinder_authz.is_tenant_member(t,'admin') then return null; end if;
  insert into public.outreach_oauth_states(tenant_id,account,generation,requested_by,state_hash,browser_hash,
    created_at,expires_at,return_to)
    select t,p.account,p.generation,auth.uid(),encode(sha256(convert_to(nonce,'UTF8')),'hex'),browser_digest,
      started,started+interval '5 minutes','/settings/mailboxes'
    from sitefinder_authz.provider_accounts p where p.tenant_id=t and p.provider='gmail'
      and p.enabled and p.account=lower(mailbox)
    on conflict(tenant_id,provider,account) do update set requested_by=excluded.requested_by,
      generation=excluded.generation,state_hash=excluded.state_hash,browser_hash=excluded.browser_hash,
      created_at=excluded.created_at,expires_at=excluded.expires_at;
  return case when found then nonce end;
end $$;

-- Trusted callback adapter supplies the browser proof and independently
-- verified profile. No tenant, URL or requester is read from the redirect.
create function sitefinder_authz.consume_connection(nonce text, browser_proof text, verified_mailbox text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare pending public.outreach_oauth_states%rowtype;
begin
  delete from public.outreach_oauth_states where state_hash=encode(sha256(convert_to(nonce,'UTF8')),'hex')
    and browser_hash=sha256(convert_to(browser_proof,'UTF8')) returning * into pending;
  if not found or pending.expires_at<=clock_timestamp()
    or pending.account is distinct from lower(verified_mailbox)
    or not sitefinder_authz.active_account(pending.requested_by) then return null; end if;
  perform 1 from sitefinder_authz.provider_accounts p
    join public.tenant_members m on m.tenant_id=p.tenant_id and m.user_id=pending.requested_by and m.role='admin'
    where p.tenant_id=pending.tenant_id and p.provider='gmail' and p.account=pending.account
      and p.enabled and p.generation=pending.generation for share;
  if not found or pending.expires_at<=clock_timestamp() then return null; end if;
  return jsonb_build_object('workspace',pending.tenant_id,'returnTo',pending.return_to,'previewOnly',true);
end $$;
revoke all on function sitefinder_authz.request_connection(uuid,text,bytea),
  sitefinder_authz.consume_connection(text,text,text) from public,anon,authenticated,service_role;
grant execute on function sitefinder_authz.request_connection(uuid,text,bytea) to authenticated;
grant execute on function sitefinder_authz.consume_connection(text,text,text) to sf_callback_test;
