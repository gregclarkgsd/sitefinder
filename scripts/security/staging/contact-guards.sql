-- Both provider previews, both contractors. The other team has the same
-- recipient, no opt-out and must retain its own independent decision.
savepoint address_checks;
do $$
declare
  x record;
  evidence text;
  padded text;
  result text;
  previous_id uuid;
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
      'reply','other_mailbox','old_reply','old_other','prior_send','uncertain','thread',
      'missing_id','blank_id','old_paired','early_reply','prior_due','old_valid_reply',
      'reply_key','reply_category','outcome_only','resolved_outcome',
      'rfc','step','due','invalid_approval','queued','approved','reviewing',
      'mail_draft','mail_queued','mail_approved','skipped','other_queue','failed'] loop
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
        elsif evidence in ('queued','approved','reviewing','skipped','other_queue','failed') then
          insert into public.outreach_leads(tenant_id,project_id,project_name,recipient_email,status)
            values(x.tenant_id,case x.project_id when 'same' then 'next' else 'same' end,'Other',
              case evidence when 'other_queue' then 'unrelated@example.test'
                when 'approved' then x.recipient_email else padded end,
              case when evidence='other_queue' then 'queued' else evidence end);
        elsif evidence in ('mail_draft','mail_queued','mail_approved') then
          insert into public.outreach_communications(tenant_id,project_id,channel,direction,status,recipient_email,occurred_at)
            values(x.tenant_id,case x.project_id when 'same' then 'next' else 'same' end,
              'email','outbound',substr(evidence,6),padded,now()-interval '3 days');
        elsif evidence='thread' then
          update public.outreach_leads set gmail_thread_id='previous-thread' where id=x.id and tenant_id=x.tenant_id;
        elsif evidence in ('rfc','step','due','invalid_approval') then
          update public.outreach_leads set
            gmail_rfc_message_id=case when evidence='rfc' then 'orphan' end,
            follow_up_step=case when evidence='step' then 1 else 0 end,
            next_follow_up_at=case when evidence='due' then now() end,
            approved_at=case when evidence='invalid_approval' then '-infinity'::timestamptz else approved_at end
            where id=x.id and tenant_id=x.tenant_id;
        elsif evidence in ('reply_key','reply_category','outcome_only','resolved_outcome') then
          insert into public.outreach_leads(tenant_id,project_id,project_name,recipient_email,status,
            sent_at,gmail_message_id,reply_message_id,reply_outcome,last_reply_at)
          values(x.tenant_id,case x.project_id when 'same' then 'next' else 'same' end,'Other',padded,
            case when evidence='resolved_outcome' then 'replied' else 'sent' end,
            now()-interval '3 days','prior-id',
            case when evidence='reply_key' then 'private-key' end,
            case when evidence='reply_category' then 'manual_review' end,
            case when evidence='resolved_outcome' then now()-interval '2 days' end)
          returning id into previous_id;
          if evidence in ('outcome_only','resolved_outcome') then
            insert into public.outreach_reply_outcomes(tenant_id,project_id,outreach_lead_id,
              provider_message_id,outcome,confidence,evidence)
            select tenant_id,project_id,id,'other-reply','manual_review',0,'fixture'
              from public.outreach_leads where id=previous_id and tenant_id=x.tenant_id;
          end if;
        elsif evidence in ('missing_id','blank_id','old_paired','early_reply','prior_due','old_valid_reply') then
          insert into public.outreach_leads(tenant_id,project_id,project_name,recipient_email,status,
            sent_at,gmail_message_id,last_reply_at,next_follow_up_at)
          values(x.tenant_id,case x.project_id when 'same' then 'next' else 'same' end,'Other',padded,
            case when evidence in ('early_reply','old_valid_reply') then 'replied' else 'sent' end,
            now()-interval '3 days',
            case evidence when 'missing_id' then null when 'blank_id' then U&'\0009\202f\feff' else 'prior-id' end,
            case evidence when 'early_reply' then now()-interval '4 days'
              when 'old_valid_reply' then now()-interval '2 days' end,
            case when evidence='prior_due' then now()+interval '1 hour' end);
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
        if result is distinct from (case when evidence in ('other_mailbox','old_other','old_paired','old_valid_reply','skipped','other_queue','resolved_outcome')
          then x.expected else 'blocked' end) then raise exception 'Missed % for %',evidence,x.expected; end if;
        perform set_config('request.jwt.claims',jsonb_build_object('sub',x.peer_actor)::text,true);
        if sitefinder_authz.preview_handoff(x.peer_team,x.peer_id) is distinct from x.expected
          then raise exception 'Contact evidence crossed workspaces'; end if;
        raise exception using errcode='ZX001',message='Undo this fictional case';
      exception when sqlstate 'ZX001' then checked:=checked+1;
      end;
    end loop;
  end loop;
  if checked<>136 then raise exception 'Incomplete contact exercise: %',checked; end if;
end $$;
rollback to address_checks;
release savepoint address_checks;
