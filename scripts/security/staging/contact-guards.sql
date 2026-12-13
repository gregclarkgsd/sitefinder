-- Both provider previews, both contractors. The other team has the same
-- recipient, no opt-out and must retain its own independent decision.
savepoint address_checks;
do $$
declare
  x record;
  evidence text;
  padded text;
  result text;
  checked int:=0;
begin
  for x in select l.id,l.tenant_id,l.recipient_email,l.approved_by,l.project_id,
      peer.id peer_id,peer.tenant_id peer_team,peer.approved_by peer_actor,
      case when l.project_id='same' then 'preview_gmail' else 'preview_attio' end expected
    from public.outreach_leads l join public.outreach_leads peer
      on l.tenant_id<>peer.tenant_id and peer.recipient_email=l.recipient_email
    where l.status='approved' and peer.status='approved'
  loop
    padded:=U&'\202f\0009'||upper(x.recipient_email)||U&'\00a0\feff';
    foreach evidence in array array['suppression','history','unsubscribed','suppressed',
      'reply','other_mailbox','old_reply','old_other','prior_send','uncertain','thread'] loop
      begin
        if evidence='suppression' then
          insert into public.outreach_suppressions(tenant_id,email,reason)
            values(x.tenant_id,lower(padded),'fixture');
        elsif evidence='history' then
          insert into public.outreach_communications(tenant_id,project_id,channel,direction,status,recipient_email,occurred_at)
            values(x.tenant_id,x.project_id,'email','outbound','sent',padded,now());
        elsif evidence in ('reply','other_mailbox','old_reply','old_other') then
          insert into public.outreach_communications(tenant_id,project_id,channel,direction,status,
            sender_email,recipient_email,occurred_at)
          values(x.tenant_id,case when evidence='old_other' then
              case x.project_id when 'same' then 'next' else 'same' end else x.project_id end,
            'email','inbound','received',
            case when evidence='other_mailbox' then 'other@example.test' else padded end,
            case when evidence='other_mailbox' then padded else 'team@example.test' end,
            case when evidence in ('old_reply','old_other') then now()-interval '2 days' else now() end);
        elsif evidence='thread' then
          update public.outreach_leads set gmail_thread_id='previous-thread' where id=x.id and tenant_id=x.tenant_id;
        elsif evidence in ('prior_send','uncertain') then
          insert into public.outreach_leads(tenant_id,project_id,project_name,recipient_email,status,sent_at)
            values(x.tenant_id,case x.project_id when 'same' then 'next' else 'same' end,'Other',padded,
              case when evidence='prior_send' then 'sent' else 'reconciliation_required' end,
              case when evidence='prior_send' then now() end);
        else
          insert into public.outreach_leads(tenant_id,project_id,project_name,recipient_email,status,last_unsubscribe_at)
            values(x.tenant_id,case x.project_id when 'same' then 'next' else 'same' end,'Other',padded,
              case evidence when 'suppressed' then 'suppressed' else 'skipped' end,
              case when evidence='unsubscribed' then now() end);
        end if;
        set local role authenticated;
        perform set_config('request.jwt.claims',jsonb_build_object('sub',x.approved_by)::text,true);
        result:=sitefinder_authz.preview_handoff(x.tenant_id,x.id);
        if result is distinct from (case when evidence in ('other_mailbox','old_other')
          then x.expected else 'blocked' end) then raise exception 'Missed % for %',evidence,x.expected; end if;
        perform set_config('request.jwt.claims',jsonb_build_object('sub',x.peer_actor)::text,true);
        if sitefinder_authz.preview_handoff(x.peer_team,x.peer_id) is distinct from x.expected
          then raise exception 'Contact evidence crossed workspaces'; end if;
        raise exception using errcode='ZX001',message='Undo this fictional case';
      exception when sqlstate 'ZX001' then checked:=checked+1;
      end;
    end loop;
  end loop;
  if checked<>44 then raise exception 'Incomplete contact exercise'; end if;
end $$;
rollback to address_checks;
release savepoint address_checks;
