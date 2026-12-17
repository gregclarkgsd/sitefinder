-- Rollback-only: run the same positive and negative flows for each contractor.
savepoint both_providers;
do $$ begin
  if current_database() not in ('sf_ci','sf_restore','sf_stage') or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' then raise exception 'Offline only'; end if;
end $$;
-- Clear only the known synthetic suppression inside this savepoint. Original
-- isolation checks (including the blocked beta lead) run before this scenario.
delete from public.outreach_suppressions where tenant_id='20000000-0000-4000-8000-000000000002'
  and email='same@example.test' and reason='fixture';
\ir contact-guards.sql
-- Allocate a separate synthetic dispatcher per provider and workspace.
with created as (
  insert into auth.users(id,email_confirmed_at)
    select gen_random_uuid(),now() from sitefinder_authz.provider_accounts returning id
), actors as (
  select id,row_number() over(order by id) n from created
), providers as (
  select *,row_number() over(order by tenant_id,provider) n from sitefinder_authz.provider_accounts
)
insert into sitefinder_authz.dispatchers(user_id,tenant_id,provider,account,expires_at)
select a.id,p.tenant_id,p.provider,p.account,now()+interval '5 minutes'
from providers p join actors a using(n);
do $$ begin
  begin
    update sitefinder_authz.dispatchers set expires_at='infinity';
    raise exception 'Unbounded dispatcher access';
  exception when check_violation then null;
  end;
end $$;

do $$
declare
  x record;
  p jsonb;
  nonce text;
  claim uuid;
  late_event text;
  processed int:=0;
begin
  for x in
    select l.id,l.tenant_id,l.project_id,l.approved_by,d.provider,d.user_id,other.user_id as foreign_actor,
           case when l.project_id='same' then l.sender_email end as mailbox
    from public.outreach_leads l
    join sitefinder_authz.dispatchers d on d.tenant_id=l.tenant_id
      and d.provider=case when l.project_id='same' then 'gmail' else 'attio' end
    join sitefinder_authz.dispatchers other on other.tenant_id<>l.tenant_id and other.provider=d.provider
    where l.status='approved' and l.project_id in ('same','next')
  loop
    set local role authenticated;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',x.approved_by)::text,true);
    if x.provider='gmail' then
      nonce:=sitefinder_authz.request_connection(x.tenant_id,x.mailbox,sha256(convert_to('proof','UTF8')));
      reset role;
      set local role sf_callback_test;
      if nonce is null or sitefinder_authz.consume_connection(nonce,'proof',x.mailbox)->>'workspace'
          is distinct from x.tenant_id::text
        or sitefinder_authz.consume_connection(nonce,'proof',x.mailbox) is not null
        then raise exception 'Callback or replay failure'; end if;
      reset role;
      set local role authenticated;
    end if;
    p:=public.workspace_handoff_preview(x.tenant_id,x.id);
    if p->>'provider' is distinct from x.provider
      or not sitefinder_authz.seal_handoff(x.tenant_id,x.id,x.provider,decode(p->>'digest','hex'))
      then raise exception 'Incorrect review route'; end if;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',x.foreign_actor)::text,true);
    if sitefinder_authz.claim_handoff(x.tenant_id,x.id,x.provider) is not null
      then raise exception 'Foreign claim'; end if;
    -- A different project can report activity after approval. Undo
    -- each scenario before continuing with the positive control.
    foreach late_event in array array['unsubscribe','reply','incomplete_history','queued','draft','missing_limit','zero_limit'] loop
    continue when x.provider<>'gmail' and late_event in ('missing_limit','zero_limit');
    begin
      reset role;
      if late_event='missing_limit' then
        delete from sitefinder_authz.mail_allowances where tenant_id=x.tenant_id and account=x.mailbox;
      elsif late_event='zero_limit' then
        update sitefinder_authz.mail_allowances set rolling_limit=0 where tenant_id=x.tenant_id and account=x.mailbox;
      elsif late_event='queued' then
        insert into public.outreach_leads(tenant_id,project_id,project_name,recipient_email,status)
          select tenant_id,case project_id when 'same' then 'next' else 'same' end,'Other',
            U&'\202f'||recipient_email||U&'\feff','queued'
          from public.outreach_leads where tenant_id=x.tenant_id and id=x.id;
      elsif late_event='draft' then
        insert into public.outreach_communications(tenant_id,project_id,channel,direction,status,recipient_email)
          select tenant_id,case project_id when 'same' then 'next' else 'same' end,'email',
            'outbound','draft',U&'\202f'||recipient_email||U&'\feff'
          from public.outreach_leads where tenant_id=x.tenant_id and id=x.id;
      elsif late_event='incomplete_history' then
        insert into public.outreach_leads(tenant_id,project_id,project_name,recipient_email,status,sent_at)
          select tenant_id,case project_id when 'same' then 'next' else 'same' end,'Other',
            U&'\202f'||recipient_email||U&'\feff','sent',now()-interval '2 days'
          from public.outreach_leads where tenant_id=x.tenant_id and id=x.id;
      elsif late_event='unsubscribe' then
        insert into public.outreach_leads(tenant_id,project_id,project_name,recipient_email,status,last_unsubscribe_at)
          select tenant_id,case project_id when 'same' then 'next' else 'same' end,'Other',
            U&'\202f'||recipient_email||U&'\feff','skipped',now()
          from public.outreach_leads where tenant_id=x.tenant_id and id=x.id;
      else
        insert into public.outreach_communications(tenant_id,project_id,channel,direction,status,sender_email,occurred_at)
          select tenant_id,case project_id when 'same' then 'next' else 'same' end,'email',
            'inbound','replied',U&'\202f'||recipient_email||U&'\feff',now()
          from public.outreach_leads where tenant_id=x.tenant_id and id=x.id;
      end if;
      set local role authenticated;
      perform set_config('request.jwt.claims',jsonb_build_object('sub',x.user_id)::text,true);
      if sitefinder_authz.claim_handoff(x.tenant_id,x.id,x.provider) is not null
        then raise exception 'Claim after %',late_event; end if;
      reset role;
      if not exists(select from sitefinder_authz.handoffs where tenant_id=x.tenant_id and lead_id=x.id
        and provider=x.provider and state='blocked' and claim_id is null)
        then raise exception 'Missing blocked state'; end if;
      raise exception using errcode='ZX001',message='Undo late event';
    exception when sqlstate 'ZX001' then null;
    end;
    end loop;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',x.user_id)::text,true);
    claim:=sitefinder_authz.claim_handoff(x.tenant_id,x.id,x.provider);
    if claim is null or not sitefinder_authz.finish_handoff(x.tenant_id,claim,'simulated')
      or sitefinder_authz.finish_handoff(x.tenant_id,claim,'second')
      then raise exception 'Receipt or replay failure'; end if;
    reset role;
    processed:=processed+1;
  end loop;
  if processed<>4 or exists(select from public.outreach_leads where sent_at is not null)
    then raise exception 'Expected four dry runs and no sends'; end if;
end $$;
rollback to both_providers;
release savepoint both_providers;
