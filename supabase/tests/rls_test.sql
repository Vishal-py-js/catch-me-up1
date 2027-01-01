-- Row Level Security tests. Run after the migration. Raises an exception on the first failure.
-- Works on Supabase local (`supabase db reset` then psql) or on plain Postgres with stub_auth.sql.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@example.com'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@example.com');

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.expect_fail(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;
  end;
  raise exception 'EXPECTED FAILURE BUT SUCCEEDED: %', label;
end $$;

-- 1. profile trigger created both profiles (checked as superuser)
do $$ begin
  assert (select count(*) from public.profiles) = 2, 'profile trigger should create one row per user';
  assert (select display_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'alice';
end $$;

-- 2. Alice writes her own rows (user_id defaults to auth.uid())
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000001');
insert into public.watch_history (media_type, tmdb_id, title, position_seconds, duration_seconds) values ('movie', 42, 'Alice Movie', 100, 7200);
insert into public.watch_history (media_type, tmdb_id, season, episode, title) values ('tv', 7, 1, 2, 'Alice Show');
insert into public.watchlist (media_type, tmdb_id, title) values ('movie', 42, 'Alice Movie');
do $$ begin
  assert (select count(*) from public.watch_history) = 2, 'alice sees own history';
  assert (select count(*) from public.watchlist) = 1, 'alice sees own watchlist';
end $$;

-- 3. upsert on the composite key updates in place
insert into public.watch_history (media_type, tmdb_id, title, position_seconds)
values ('movie', 42, 'Alice Movie', 900)
on conflict (user_id, media_type, tmdb_id, season, episode) do update set position_seconds = excluded.position_seconds;
do $$ begin
  assert (select count(*) from public.watch_history where tmdb_id = 42) = 1, 'upsert must not duplicate';
  assert (select position_seconds from public.watch_history where tmdb_id = 42) = 900, 'upsert must update';
end $$;

-- 4. Alice cannot write rows for Bob
select pg_temp.expect_fail($q$insert into public.watch_history (user_id, media_type, tmdb_id, title) values ('bbbbbbbb-0000-0000-0000-000000000002', 'movie', 1, 'x')$q$, 'insert history as another user');
select pg_temp.expect_fail($q$insert into public.watchlist (user_id, media_type, tmdb_id, title) values ('bbbbbbbb-0000-0000-0000-000000000002', 'movie', 1, 'x')$q$, 'insert watchlist as another user');
select pg_temp.expect_fail($q$update public.profiles set id = 'bbbbbbbb-0000-0000-0000-000000000002' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$q$, 'hijack profile id');

-- 5. Bob sees none of Alice's data and cannot modify or delete it
reset role;
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
do $$ begin
  assert (select count(*) from public.watch_history) = 0, 'bob must not see alice history';
  assert (select count(*) from public.watchlist) = 0, 'bob must not see alice watchlist';
  assert (select count(*) from public.profiles) = 1, 'bob sees only his own profile';
end $$;
update public.watch_history set position_seconds = 0 where tmdb_id = 42;
delete from public.watch_history;
delete from public.watchlist;
update public.profiles set display_name = 'hacked' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
reset role;
do $$ begin
  assert (select position_seconds from public.watch_history where tmdb_id = 42) = 900, 'bob update must affect 0 rows';
  assert (select count(*) from public.watch_history) = 2, 'bob delete must affect 0 rows';
  assert (select count(*) from public.watchlist) = 1, 'bob delete must affect 0 rows';
  assert (select display_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'alice', 'profile untouched';
end $$;

-- 6. Bob can edit his own profile; constraints hold
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
update public.profiles set display_name = 'Bobby' where id = 'bbbbbbbb-0000-0000-0000-000000000002';
do $$ begin assert (select display_name from public.profiles) = 'Bobby'; end $$;
select pg_temp.expect_fail($q$update public.profiles set display_name = '' where id = 'bbbbbbbb-0000-0000-0000-000000000002'$q$, 'empty display name');
select pg_temp.expect_fail($q$insert into public.watch_history (media_type, tmdb_id, title) values ('book', 1, 'x')$q$, 'bad media_type');
select pg_temp.expect_fail($q$insert into public.watch_history (media_type, tmdb_id, season, episode, title) values ('movie', 1, 1, 1, 'x')$q$, 'movie with season');
select pg_temp.expect_fail($q$insert into public.watch_history (media_type, tmdb_id, title, position_seconds) values ('movie', 1, 'x', -5)$q$, 'negative position');
select pg_temp.expect_fail($q$insert into public.watch_history (media_type, tmdb_id, title) values ('movie', 0, 'x')$q$, 'tmdb_id zero');
select pg_temp.expect_fail($q$update public.watchlist set title = 'x'$q$, 'watchlist has no update privilege');

-- 7. ai_summaries is unreachable for clients
select pg_temp.expect_fail($q$select * from public.ai_summaries$q$, 'authenticated reads ai_summaries');
select pg_temp.expect_fail($q$insert into public.ai_summaries (media_type, tmdb_id, mode, range_end_seconds, subtitle_source, model, content) values ('movie', 1, 'quick', 10, 's', 'm', 'c')$q$, 'authenticated writes ai_summaries');
reset role;

-- 8. anon has no access at all
set local role anon;
select pg_temp.expect_fail($q$select * from public.watch_history$q$, 'anon reads history');
select pg_temp.expect_fail($q$select * from public.watchlist$q$, 'anon reads watchlist');
select pg_temp.expect_fail($q$select * from public.profiles$q$, 'anon reads profiles');
select pg_temp.expect_fail($q$insert into public.watchlist (user_id, media_type, tmdb_id, title) values ('aaaaaaaa-0000-0000-0000-000000000001', 'movie', 9, 'x')$q$, 'anon inserts');
reset role;

-- 9. server (service role / superuser) can write the cache; duplicates are rejected
insert into public.ai_summaries (media_type, tmdb_id, mode, range_end_seconds, subtitle_source, model, content) values ('movie', 1, 'quick', 1800, 'src@1', 'm', 'summary');
select pg_temp.expect_fail($q$insert into public.ai_summaries (media_type, tmdb_id, mode, range_end_seconds, subtitle_source, model, content) values ('movie', 1, 'quick', 1800, 'src@1', 'm', 'dup')$q$, 'duplicate cache key');

-- 9b. Phase 3: cache key covers language, prompt version and model; subtitle_tracks is server-only
insert into public.ai_summaries (media_type, tmdb_id, mode, range_end_seconds, subtitle_source, model, content, language, prompt_version)
  values ('movie', 1, 'quick', 1800, 'src@1', 'm', 'other language', 'es', 'v1');
insert into public.ai_summaries (media_type, tmdb_id, mode, range_end_seconds, subtitle_source, model, content, prompt_version)
  values ('movie', 1, 'quick', 1800, 'src@1', 'm', 'other prompt', 'v2');
insert into public.ai_summaries (media_type, tmdb_id, mode, range_end_seconds, subtitle_source, model, content)
  values ('movie', 1, 'quick', 1800, 'src@1', 'm2', 'other model');
select pg_temp.expect_fail($q$insert into public.ai_summaries (media_type, tmdb_id, mode, range_end_seconds, subtitle_source, model, content) values ('movie', 1, 'quick', 1800, 'src@1', 'm', 'dup again')$q$, 'duplicate full cache key');

insert into public.subtitle_tracks (media_type, tmdb_id, language, provider, status, provider_track_id, parser_version, segments, last_cue_end_seconds)
  values ('movie', 5, 'en', 'opensubtitles', 'found', '123', 'p1', '[[0,1000,"hi"]]', 1);
insert into public.subtitle_tracks (media_type, tmdb_id, season, episode, language, provider, status)
  values ('tv', 5, 1, 1, 'en', 'opensubtitles', 'not_found');
select pg_temp.expect_fail($q$insert into public.subtitle_tracks (media_type, tmdb_id, language, provider, status) values ('movie', 6, 'en', 'opensubtitles', 'found')$q$, 'found track without segments');
select pg_temp.expect_fail($q$insert into public.subtitle_tracks (media_type, tmdb_id, language, provider, status) values ('movie', 5, 'en', 'opensubtitles', 'not_found')$q$, 'duplicate track key');
select pg_temp.expect_fail($q$insert into public.subtitle_tracks (media_type, tmdb_id, language, provider, status) values ('book', 7, 'en', 'x', 'not_found')$q$, 'bad media type');

select pg_temp.as_user('bbbbbbbb-0000-0000-0000-000000000002');
select pg_temp.expect_fail($q$select * from public.subtitle_tracks$q$, 'authenticated reads subtitle_tracks');
select pg_temp.expect_fail($q$insert into public.subtitle_tracks (media_type, tmdb_id, language, provider, status) values ('movie', 9, 'en', 'x', 'not_found')$q$, 'authenticated writes subtitle_tracks');
reset role;
set local role anon;
select pg_temp.expect_fail($q$select * from public.subtitle_tracks$q$, 'anon reads subtitle_tracks');
reset role;

-- 10. deleting a user cascades
delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin
  assert (select count(*) from public.watch_history) = 0, 'cascade history';
  assert (select count(*) from public.watchlist) = 0, 'cascade watchlist';
  assert (select count(*) from public.profiles) = 1, 'cascade profile';
end $$;

rollback;
\echo ALL RLS TESTS PASSED
