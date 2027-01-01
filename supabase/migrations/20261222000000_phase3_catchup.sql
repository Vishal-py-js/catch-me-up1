-- Phase 3: Catch Me Up support.
--  * ai_summaries: cache key now also covers language, prompt version and model.
--  * subtitle_tracks: shared cache of parsed subtitles (protects the provider's download quota).
-- Both tables are server-only: RLS is enabled with no policies, and clients have no privileges.

------------------------------------------------------------------------------
-- ai_summaries: widen the unique cache key
------------------------------------------------------------------------------
alter table public.ai_summaries
  add column if not exists language text not null default 'en',
  add column if not exists prompt_version text not null default 'v1';

do $$
declare c text;
begin
  -- Drop the Phase 2 unique constraint whatever name Postgres gave it.
  for c in
    select conname from pg_constraint
    where conrelid = 'public.ai_summaries'::regclass and contype = 'u'
  loop
    execute format('alter table public.ai_summaries drop constraint %I', c);
  end loop;
end $$;

alter table public.ai_summaries
  add constraint ai_summaries_cache_key unique (
    media_type, tmdb_id, season, episode, mode,
    range_start_seconds, range_end_seconds,
    subtitle_source, language, prompt_version, model
  );

create index if not exists ai_summaries_created_idx on public.ai_summaries (created_at);

------------------------------------------------------------------------------
-- subtitle_tracks
-- segments is a compact array of [startMs, endMs, text] triples.
-- status 'not_found' is a negative cache entry (checked_at decides when to look again).
------------------------------------------------------------------------------
create table public.subtitle_tracks (
  id uuid primary key default gen_random_uuid(),
  media_type text not null check (media_type in ('movie', 'tv')),
  tmdb_id integer not null check (tmdb_id > 0),
  season integer not null default 0 check (season >= 0),
  episode integer not null default 0 check (episode >= 0),
  language text not null check (char_length(language) between 2 and 12),
  provider text not null check (char_length(provider) between 1 and 40),
  status text not null check (status in ('found', 'not_found')),
  provider_track_id text,
  release_name text check (release_name is null or char_length(release_name) <= 300),
  last_cue_end_seconds integer check (last_cue_end_seconds is null or last_cue_end_seconds >= 0),
  parser_version text,
  segments jsonb,
  fetched_at timestamptz not null default now(),
  check (status = 'not_found' or (segments is not null and provider_track_id is not null and parser_version is not null)),
  unique (media_type, tmdb_id, season, episode, language, provider)
);

alter table public.subtitle_tracks enable row level security;

revoke all on public.subtitle_tracks from anon, authenticated;
revoke all on public.ai_summaries from anon, authenticated;
