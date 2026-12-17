-- Compare against the pre-rollback commitment, never a value taken
-- from the recovered database. Include the random ID and explicit nulls.
select encode(sha256(convert_to(jsonb_agg(jsonb_build_array(receipt_id,kind,hold)
    order by receipt_id)::text,'UTF8')),'hex') is not distinct from :'expected_digest'
    as decisions_match
from recovery_review.receipts
\gset
\if :decisions_match
\else
  do $$ begin raise exception 'Receipt decisions differ from original batch'; end $$;
\endif
