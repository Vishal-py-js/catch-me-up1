-- Phase 2: profiles, watch history, watchlist, AI summary cache.
-- Content is identified by TMDB id + media type. All private tables use Row Level Security.

------------------------------------------------------------------------------
-- Helpers
------------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

------------------------------------------------------------------------------
-- profiles (one row per auth user)
------------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

create policy profiles_select_own on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy profiles_insert_own on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Create the profile automatically when a user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(left(split_part(coalesce(new.email, ''), '@', 1), 60), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

------------------------------------------------------------------------------
-- watch_history (one row per movie, or per episode)
-- season/episode are 0 for movies so the composite key stays unique.
------------------------------------------------------------------------------
create table public.watch_history (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  media_type text not null check (media_type in ('movie', 'tv')),
  tmdb_id integer not null check (tmdb_id > 0),
  season integer not null default 0 check (season >= 0),
  episode integer not null default 0 check (episode >= 0),
  title text not null check (char_length(title) between 1 and 300),
  poster_path text check (poster_path is null or char_length(poster_path) <= 200),
  backdrop_path text check (backdrop_path is null or char_length(backdrop_path) <= 200),
  position_seconds integer not null default 0 check (position_seconds >= 0),
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  completed boolean not null default false,
  last_watched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (user_id, media_type, tmdb_id, season, episode),
  check (media_type = 'tv' or (season = 0 and episode = 0))
);

create index watch_history_recent_idx on public.watch_history (user_id, last_watched_at desc);

alter table public.watch_history enable row level security;

create policy watch_history_select_own on public.watch_history
  for select to authenticated using ((select auth.uid()) = user_id);
create policy watch_history_insert_own on public.watch_history
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy watch_history_update_own on public.watch_history
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy watch_history_delete_own on public.watch_history
  for delete to authenticated using ((select auth.uid()) = user_id);

------------------------------------------------------------------------------
-- watchlist
------------------------------------------------------------------------------
create table public.watchlist (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  media_type text not null check (media_type in ('movie', 'tv')),
  tmdb_id integer not null check (tmdb_id > 0),
  title text not null check (char_length(title) between 1 and 300),
  poster_path text check (poster_path is null or char_length(poster_path) <= 200),
  backdrop_path text check (backdrop_path is null or char_length(backdrop_path) <= 200),
  added_at timestamptz not null default now(),
  primary key (user_id, media_type, tmdb_id)
);

create index watchlist_recent_idx on public.watchlist (user_id, added_at desc);

alter table public.watchlist enable row level security;

create policy watchlist_select_own on public.watchlist
  for select to authenticated using ((select auth.uid()) = user_id);
create policy watchlist_insert_own on public.watchlist
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy watchlist_delete_own on public.watchlist
  for delete to authenticated using ((select auth.uid()) = user_id);

------------------------------------------------------------------------------
-- ai_summaries: shared cache for Catch Me Up (used from Phase 3).
-- A summary depends only on the content, mode, timestamp range and subtitle
-- source, not on who asked, so it is shared. There are deliberately NO policies:
-- clients cannot read or write it. Only the server, using the service-role key
-- (which bypasses RLS), touches this table.
------------------------------------------------------------------------------
create table public.ai_summaries (
  id uuid primary key default gen_random_uuid(),
  media_type text not null check (media_type in ('movie', 'tv')),
  tmdb_id integer not null check (tmdb_id > 0),
  season integer not null default 0 check (season >= 0),
  episode integer not null default 0 check (episode >= 0),
  mode text not null check (mode in ('quick', 'detailed', 'recent_5', 'recent_10', 'characters')),
  range_start_seconds integer not null default 0 check (range_start_seconds >= 0),
  range_end_seconds integer not null,
  subtitle_source text not null,
  model text not null,
  content text not null,
  created_at timestamptz not null default now(),
  check (range_end_seconds >= range_start_seconds),
  unique (media_type, tmdb_id, season, episode, mode, range_start_seconds, range_end_seconds, subtitle_source)
);

alter table public.ai_summaries enable row level security;

------------------------------------------------------------------------------
-- Privileges (least privilege; RLS still applies on top)
------------------------------------------------------------------------------
revoke all on public.profiles, public.watch_history, public.watchlist, public.ai_summaries from anon, authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.watch_history to authenticated;
grant select, insert, delete on public.watchlist to authenticated;
