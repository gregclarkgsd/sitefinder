-- Only synthetic projected rows, under each restored user's actual SQL
-- permissions. No Auth records, workspace keys or address maps exported.
select actor as first_actor from pg_temp.expected_pairs order by actor limit 1 \gset
select actor as second_actor from pg_temp.expected_pairs order by actor desc limit 1 \gset
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',:'first_actor')::text,true) \gset
\ir transfer-view.sql
select set_config('request.jwt.claims',jsonb_build_object('sub',:'second_actor')::text,true) \gset
\ir transfer-view.sql
reset role;
