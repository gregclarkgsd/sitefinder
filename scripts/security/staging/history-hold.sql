-- Offline only; the empty-workspace check runs in the same transaction.
\ir check-rollback.sql
create role sf_history_review login noinherit;
create role sf_history_audit login noinherit;
create schema history_hold;
revoke all on schema history_hold from public,anon,authenticated,service_role;
grant usage on schema history_hold to sf_history_review,sf_history_audit;

-- An empty template allows LIKE without giving the intake login read access.
create table history_hold.shape (
  kind text not null check(kind in ('project','lead','reply','communication','link','enrichment',
    'suppression','tracking','note','task','save')),
  token uuid primary key, project uuid, lead uuid,
  raw boolean, marker_hold boolean, buyer_history boolean, paired boolean, incomplete boolean, recipient_hold boolean,
  activity text check(activity in ('call','reply','outbound','unknown')),
  party_hold boolean,
  ownership text check(ownership in ('consistent','conflict','missing','inactive','disputed','restricted','unreviewed')),
  missing_creator boolean, dispatch_review boolean, reply_review boolean, bounce_review boolean,
  entity text check(entity in ('company','person','project','deal')),
  check ((kind='link')=(entity is not null)),
  check ((kind in ('lead','communication'))=(bounce_review is not null)),
  check ((kind in ('lead','communication','suppression'))=(missing_creator is not null)),
  check ((kind='project')=(ownership is not null)),
  check ((kind='project')=(buyer_history is not null)),
  check ((kind='project')=(raw is not null) and (kind='project')=(marker_hold is not null)),
  check ((kind='lead')=(dispatch_review is not null)
    and (kind='lead')=(reply_review is not null)
    and (kind='lead')=(paired is not null) and (kind='lead')=(incomplete is not null)
    and (kind='lead')=(recipient_hold is not null)),
  check ((kind='communication')=(activity is not null) and (kind='communication')=(party_hold is not null))
);
create table history_hold.records (like history_hold.shape including all);
create table history_hold.batch (
  singleton boolean primary key default true check(singleton),
  digest bytea not null check(octet_length(digest)=32)
);
revoke all on all tables in schema history_hold from public,anon,authenticated,service_role;
alter table history_hold.shape enable row level security;
alter table history_hold.batch enable row level security;
alter table history_hold.records enable row level security;
grant select on history_hold.shape to sf_history_review;
grant insert on history_hold.batch,history_hold.records to sf_history_review;
grant select on history_hold.batch,history_hold.records to sf_history_audit;
create policy receive on history_hold.batch for insert to sf_history_review with check (true);
create policy receive on history_hold.records for insert to sf_history_review with check (true);
create policy audit on history_hold.batch for select to sf_history_audit using (true);
create policy audit on history_hold.records for select to sf_history_audit using (true);
