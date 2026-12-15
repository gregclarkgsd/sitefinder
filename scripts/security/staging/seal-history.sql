-- The disposable fixture owner ends the intake window. Lock before the
-- final comparison so a pending write cannot slip between audit and seal.
\set ON_ERROR_STOP on
begin;
set local lock_timeout='2s';
set local statement_timeout='10s';
\ir check-rollback.sql
lock table history_hold.batch, history_hold.records in access exclusive mode;
\set history_closed false
\ir history-access.sql
revoke all on all tables in schema history_hold from sf_history_review;
revoke all on schema history_hold from sf_history_review;
drop policy receive on history_hold.records;
drop policy receive on history_hold.batch;
alter role sf_history_review nologin;
\set history_closed true
\ir history-access.sql
\set held_relation history_hold.records
\ir history-digest.sql
select count(*)=1 and bool_and(encode(digest,'hex')=:'decision_digest') as sealed
from history_hold.batch
\gset
\if :sealed
  commit;
\else
  do $$ begin raise exception 'Unexpected history receipt'; end $$;
\endif
