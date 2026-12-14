-- Separate audit transaction, after workspace rollback. Only random
-- references and controlled values may survive this disposable rehearsal.
begin;
set local statement_timeout = '5s';
set local lock_timeout = '3s';
do $$ begin
  if current_database()<>'sf_restore' or inet_server_addr() is not null
    or current_setting('listen_addresses')<>'' or exists(select from auth.users)
    or exists(select from public.tenants) or exists(select from public.ccs_projects)
    or exists(select from pg_extension where extname in ('pg_net','pg_cron'))
    then raise exception 'Requires rolled-back offline restore'; end if;
end $$;
create schema recovery_review;
revoke all on schema recovery_review from public,anon,authenticated,service_role;
create table recovery_review.receipts (
  receipt_id uuid primary key,
  kind text not null check(kind in ('project','note','save','task','tracking','communication',
    'suppression','lead','reply','link','enrichment')),
  hold text check(hold in ('source rights not confirmed','no single reviewed owner',
    'ambiguous project key','invalid project history','raw source pending','requires separate review',
    'suppression review required','unresolved opt-out','communication review required',
    'dependent history pending','other buyer history','actor mismatch','unresolved parent','lead opt-out')),
  rolled_back_at timestamptz not null default transaction_timestamp()
);
alter table recovery_review.receipts enable row level security;
revoke all on recovery_review.receipts from public,anon,authenticated,service_role;
insert into recovery_review.receipts(receipt_id,kind,hold)
  select * from jsonb_to_recordset(:'receipts'::jsonb) r(receipt_id uuid,kind text,hold text);
-- Do not commit if a kind disappeared or counts shifted between relations.
create temp table receipt_counts(kind text primary key, inputs bigint not null) on commit drop;
revoke all on receipt_counts from public,anon,authenticated,service_role;
insert into receipt_counts select * from jsonb_to_recordset(:'legacy_counts'::jsonb) i(kind text,inputs bigint);
\unset legacy_counts
do $$ begin
  if (select count(*) from pg_temp.receipt_counts)<>11 or exists(
    select from pg_temp.receipt_counts i full join
      (select kind,count(*) total from recovery_review.receipts group by kind) r using(kind)
    where i.inputs is distinct from coalesce(r.total,0))
    then raise exception 'Receipt reconciliation failed'; end if;
end $$;
\ir check-decisions.sql
\if :{?disconnect_receipts}
  do $$ begin
    if (select count(*) from recovery_review.receipts)<>70 then
      raise exception 'Expected the full uncommitted receipt set';
    end if;
  end $$;
  \echo disconnecting-with-receipts-uncommitted
  \q
\endif
commit;
\if :{?lose_confirmation}
  -- Simulate failure of the confirmation step after a durable commit.
  -- No subsequent unlock or success path should run in this client.
  do $$ begin raise exception 'Synthetic confirmation unavailable'; end $$;
\endif
