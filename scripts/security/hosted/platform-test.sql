-- Local doubles for Supabase-managed objects. Never run on hosted infrastructure.
do $$ begin
  if current_database()<>'sf_stage' or inet_server_addr() is not null or current_setting('listen_addresses')<>''
    then raise exception 'Private socket only'; end if;
end $$;
create schema storage;
create table storage.buckets(id text primary key);
create table storage.objects(bucket_id text,name text);
alter table storage.objects enable row level security;
alter table auth.sessions add column user_id uuid, add column not_after timestamptz;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select current_setting('request.jwt.claims',true)::jsonb
$$;
