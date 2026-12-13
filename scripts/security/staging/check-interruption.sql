begin isolation level repeatable read read only;
set local statement_timeout = '5s';
\ir check-rollback.sql
do $$ begin
  if to_regnamespace('recovery_review') is not null then
    raise exception 'Partial receipts survived disconnect';
  end if;
end $$;
commit;
