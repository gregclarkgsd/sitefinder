-- Reconstruct the source JSONB from typed columns, including null references.
-- Both endpoints run the same PG version; ordering is independent of COPY.
select encode(sha256(convert_to(string_agg(to_jsonb(m)::text,E'\n' order by token),
  'UTF8')),'hex') is not distinct from :'decision_digest' as matched
from (
  select kind,token,project,lead,false as "missingParent",
    jsonb_strip_nulls(jsonb_build_object(
      'raw',raw,'markerHold',marker_hold,'buyerHistory',buyer_history,'ownership',ownership,
      'missingCreator',missing_creator,'entity',entity,
      'paired',paired,'incomplete',incomplete,'recipientHold',recipient_hold,'dispatchReview',dispatch_review,
      'replyReview',reply_review,'bounceReview',bounce_review,'partyHold',party_hold,'activity',activity)) as flags
  from :held_relation
) m
\gset
\if :matched
\else
  do $$ begin raise exception 'History evidence mismatch'; end $$;
\endif
