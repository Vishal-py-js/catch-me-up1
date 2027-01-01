# Lumen

A cinematic movie and TV streaming web app. Metadata comes from TMDB, playback from the Vidy embed, and
(Phase 3) spoiler-free "Catch Me Up" recaps from an LLM.

**Status: Phases 1 and 2 complete** (core app and player; accounts, watchlist, watch history, continue watching),
automatic failover between playback providers, and Catch Me Up (Phase 3).
The AI assistant, smart discovery and smart resume are Phase 4 and are not built yet.

## Stack

Next.js 16 (App Router, Cache Components) · TypeScript (strict) · Tailwind CSS 4 · shadcn/ui-style primitives ·
Lucide · Motion · Zustand · Zod · Vitest. Planned: Supabase, an LLM API, Upstash Redis, Vercel.

> This Next.js version has breaking changes. `AGENTS.md` points to the bundled docs in `node_modules/next/dist/docs/`.
> `cacheComponents` is on: data fetching happens inside `'use cache'` functions or behind `<Suspense>`.

## Setup

```bash
npm install
cp .env.example .env.local   # then set TMDB_READ_ACCESS_TOKEN
npm run dev
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `TMDB_READ_ACCESS_TOKEN` | yes | TMDB v4 read token. Server-only. |
| `TMDB_API_KEY` | alt. | v3 key, used only if the token is unset. |
| `NEXT_PUBLIC_SUPABASE_URL` | for accounts | Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | for accounts | Supabase publishable key. |
| `NEXT_PUBLIC_SITE_URL` | prod | Public origin for email confirmation links. |
| `NEXT_PUBLIC_VIDY_EXTRA_ORIGINS` | no | Extra https origins allowed to send player messages. |
| `NEXT_PUBLIC_STREAM_PROVIDERS` | no | Order of the source tabs (`vidy`, `bingeapi`); the first is the default. |
| `NEXT_PUBLIC_BINGEAPI_EXTRA_ORIGINS` | no | Extra https origins allowed to send BingeAPI player messages. |
| `NEXT_PUBLIC_FAILOVER_*_MS` | no | Failover timeouts (see below). |
| `GEMINI_API_KEY` | for recaps | Google Gemini API key. Server-only. (`LLM_API_KEY` also works.) |
| `LLM_MODEL` | no | Defaults to `gemini-3.5-flash-lite`, a low-cost model. |
| `LLM_PROVIDER` | no | `gemini` (default) or `anthropic` (then use `LLM_API_KEY`). |
| `LLM_GEMINI_THINKING_LEVEL` | no | Optional reasoning level for Gemini (for example `low`). |
| `OPENSUBTITLES_API_KEY` / `_USERNAME` / `_PASSWORD` | for recaps | OpenSubtitles.com consumer key and account. |
| `SUPABASE_SERVICE_ROLE_KEY` | recommended | Durable shared cache for subtitles and recaps. Server-only; bypasses RLS. |
| `ENABLE_PLAYER_DEBUG` | no | Expose `/watch/debug` in production (read at build time). |
| `TMDB_API_BASE_URL` | no | Point the TMDB client at a stub for testing. |

Without Supabase variables the app runs signed-out and keeps progress in the browser. Without TMDB credentials the app still builds and runs; each section shows a setup message instead of data.

Scripts: `npm run dev`, `build`, `start`, `lint`, `typecheck`, `test`.

## Accounts (Supabase)

1. Create a Supabase project and set the two `NEXT_PUBLIC_SUPABASE_*` variables.
2. Apply `supabase/migrations/20261221000000_phase2_core.sql` (SQL editor, or `supabase db push`). It creates
   `profiles`, `watch_history`, `watchlist` and `ai_summaries`, enables Row Level Security, and adds a trigger that
   creates a profile on sign-up.
3. Authentication > Providers: keep Email enabled. If "Confirm email" is on, add
   `https://your-domain/auth/callback` (and `http://localhost:3000/auth/callback`) under Authentication > URL
   Configuration > Redirect URLs, and set the Site URL.

Behaviour:
- Signed out: progress is saved in this browser. After signing in, it is imported once (existing cloud rows win).
- Signed in: progress saves to `watch_history` about every 15 s, on pause, on end and when the tab closes. Titles past 95%
  are marked completed and leave Continue Watching but stay in history.
- `/watchlist`, `/history` and `/profile` redirect to `/login` when signed out (enforced in `src/proxy.ts` and again on each page).
- The watchlist stores title and artwork fetched from TMDB on the server, never values sent by the browser.

**Tests for the database** (`supabase/tests/`): `rls_test.sql` checks that users cannot read, write, update or delete
each other's rows, that `anon` has no access, that constraints hold, that `ai_summaries` is closed to clients, and that
deleting a user cascades. On Supabase local run it after `supabase db reset`. On plain Postgres, load `stub_auth.sql` first.

## Catch Me Up

Press **Catch me up** under the player to get a recap of everything watched so far: *Quick recap* (3 to 5 bullets),
*Detailed* (chronological events and character development), *Last 5 min*, *Last 10 min*, or *Characters*. The recap opens in a
panel over the video. The position is a snapshot of when you pressed the button; the panel offers to update once you have
watched on.

### Setup
1. Apply `supabase/migrations/20261222000000_phase3_catchup.sql` after the Phase 2 migration.
2. Set `GEMINI_API_KEY`, the three `OPENSUBTITLES_*` variables and `SUPABASE_SERVICE_ROLE_KEY` (see `.env.example`).
3. Create an API consumer at opensubtitles.com/consumers, and use an account whose download allowance fits your traffic.

### Pipeline
Player position (`usePlayerStore`) → `POST /api/catch-up` → subtitles (store, else OpenSubtitles, then cached) →
timing check → spoiler cutoff → extraction → transcript → LLM → name check → cache.
Subtitle retrieval is independent of the playback providers: `src/lib/subtitles/` defines a `SubtitleProvider` interface that
returns standard timestamped segments, and `OpenSubtitlesProvider` is one implementation. Add or swap sources by passing another
provider to `getCatchUpDeps()`; nothing in Catch Me Up changes.

### Spoiler protection (the part to review)
Protection is structural: the model is never given anything that could spoil, rather than being asked to hold it back.
- **Only past dialogue is sent.** The cutoff is the viewer's position, pulled back by a safety margin (15 s plus 1% of the
  position, at most 120 s) and rounded down to a whole minute. Both steps can only remove dialogue. The margin covers subtitle
  files whose clock runs behind the stream: for any offset up to the margin, the last cue sent has already been shown.
- **A runtime guard** throws if a cue after the cutoff ever reaches the prompt builder.
- **Wrong-version subtitles are refused.** If the file's last cue ends more than 3% after the video, or covers under 60% of it,
  it belongs to another cut, its timestamps cannot be trusted, and the viewer is told so rather than risking a spoiler.
- **TV:** only the requested episode's subtitles are fetched. No other episode, no season overview.
- **The model is not told what it is watching.** No title, year, TMDB synopsis, cast, release name or ids. The prompt tells it to
  rely only on the transcript, and not to use or try to recall anything it knows about the film.
- **Names are checked.** Proper nouns in a recap that never appear in the dialogue suggest prior knowledge leaking in. At three
  or more, the recap is regenerated once; if it still strays it is shown with a note and not cached.
- **Subtitles are treated as data.** They are wrapped in a transcript block, and the prompt says to ignore instructions inside it.
- **No guessing.** No subtitles, an unreadable file, a different cut, or too little dialogue yet all produce a clear message,
  never a made-up recap.
- Recaps paraphrase and avoid quoting dialogue.

Tests (`src/lib/catchup/catchup.test.ts`) put a unique marker in every subtitle line and assert that no line after the cutoff
ever appears in what the model receives, for every mode, many positions (including random and extreme ones), movies and episodes.
Breaking the margin, rounding or extraction makes dozens of them fail.

### Troubleshooting Catch Me Up
The button is always available. Before the player has reported a position, the panel explains what to do (press play, then choose
*Check again*). When something is missing, the panel shows a friendly message, and **in development** a "Setup hint" naming the
missing variable (for example `OPENSUBTITLES_API_KEY is not set`). In production the hint is never sent to viewers; the server log
carries a line such as `[catch-up] subtitle provider problem: not_configured` instead.

| Panel says | Usually means |
| --- | --- |
| "Sign in to use Catch Me Up" | Accounts are configured and you are signed out (or set `CATCHUP_REQUIRE_SIGN_IN=false`). |
| "Subtitles can't be fetched right now" | OpenSubtitles credentials missing, rejected, or out of downloads (see the hint). |
| "No subtitles are available" | OpenSubtitles has nothing for this title and language. |
| "Don't match this version of the video" | The subtitle file's length differs from the video; no safe recap is possible. |
| "AI recaps are not set up" | `GEMINI_API_KEY` is missing or rejected. |
| "Press play in the video..." | The player has not reported a position yet. |

### If recaps still do not work
In development the recap panel ends with **Diagnostics (development only) → Copy diagnostics**. It copies one block of plain JSON
with: the player's state (status, position, how long ago it last reported), a count and samples of every message the player sent
(and how each was understood or rejected), the last answer from `/api/catch-up`, and which settings exist (never their values). Paste that
to whoever is helping. `GET /api/catch-up` (development only) returns the settings part on its own.

To see the raw player messages yourself, open the browser console on the watch page, paste this, play for a few seconds, and read the output:

```js
addEventListener("message", (e) => console.log(e.origin, typeof e.data === "string" ? e.data.slice(0, 300) : e.data));
```

**Copy diagnostics** also tests your connections (`?probe=1`): one cheap call to OpenSubtitles (reachability, API key, login; no
search or download) and one to Gemini (reachability, key, model name; no tokens). Typical results:

| Probe / hint | Meaning |
| --- | --- |
| `ENOTFOUND`, `EAI_AGAIN` | DNS lookup failed: no internet, bad DNS, or a network that blocks the domain. |
| `ECONNRESET`, `timed out`, `UND_ERR_CONNECT_TIMEOUT` | Connections are dropped or time out, often an ISP or firewall block. Try another network or a VPN. |
| `CERT_*`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE` | Something (antivirus, proxy) is intercepting HTTPS. |
| `the request could not be sent` | A stray quote, space or non-ASCII character in `OPENSUBTITLES_API_KEY` or `OPENSUBTITLES_USER_AGENT`. |
| status `401`/`403` | The key or login was rejected; the API's own message is shown. |
| login `failed` | Username or password wrong (the key itself is fine). |
| Gemini status `404` | `LLM_MODEL` is not a model this key can use. |

The player's events are accepted flat (`{"event":"timeupdate","currentTime":12,"duration":7200}`) or wrapped
(`{"type":"PLAYER_EVENT","data":{...}}`), and `seeked` counts as a position report. Vidy reports the position as `currentTime` on some
messages and as `timestamp` (seconds) on others, and `play`, `pause` and `ended` use only the second form, so both are read. Vidy also
sends every tick twice; the repeat is treated as a heartbeat, not a second position. Anything else is listed in the diagnostics as
`rejected: unrecognized_message`, with an example.

### Choosing the model
Recaps use Google's Gemini API with a low-cost model by default (`gemini-3.5-flash-lite`); `LLM_MODEL` selects another, for example
`gemini-3.1-flash-lite` or the larger `gemini-3.5-flash`. `LLM_PROVIDER=anthropic` switches to Claude. The model is part of the recap
cache key, so changing it never serves recaps written by the old one. All spoiler protection happens before and after the model
(what it is sent, and the name check on what it returns), so it applies to every model. Smaller models follow instructions less
reliably, so if you see recaps that are vague, wrong, or flagged with "names may not come from the dialogue", try the next model up.

Gemini specifics handled in `src/lib/ai/gemini.ts`: the key travels in a header, never the URL; `temperature` and similar settings are
not sent, because current Gemini models ignore them; the output limit leaves room for reasoning tokens; content the provider's safety
filters refuse becomes a plain "can't be written for this part" message; and the provider's own error text goes to the server log
(never to the viewer) to help with setup problems such as a wrong model name or an unsupported thinking level.

### Caching and cost
Subtitles are stored per title, language and provider (and "not found" for 24 h), so a title costs one OpenSubtitles download
ever. Recaps are cached per title, mode, minute bucket, subtitle file, language, prompt version and model, so repeat views are free
and shared between viewers. Concurrent identical requests share one model call. Recaps require sign-in when accounts are
configured, and new recaps are limited per person (8 per minute and 60 per hour; 3 and 10 for anonymous use). Cache hits are not counted.

## Playback sources

Two sources can play a title, and **the viewer chooses**: a **Source** toggle (Vidy | BingeAPI) sits beside *Catch me up* under the player.
Nothing ever switches by itself. Switching rebuilds the player on the other source and resumes about 3 s before where you were (Vidy takes
the position in its URL; BingeAPI has no such option, so a `seek` command is sent once its player reports its duration). The choice is
remembered on this device. A source that cannot play the current title (BingeAPI has no specials) is greyed out. Progress saving, Continue
Watching and Catch Me Up work the same on either source, because each source's messages are translated into the same neutral events
(`timeupdate`, `play`, `pause`, `ended`).

Sources implement one interface in `src/lib/streaming/` (embed URL, iframe `allow` value, trusted origins, a message parser, how to resume)
and are registered in `PROVIDERS` (`lib/streaming/config.ts`). `NEXT_PUBLIC_STREAM_PROVIDERS` sets the order of the tabs (first = default).

**BingeAPI details.** Its events are objects `{ source: "bingeapi_player", event, info }`, with `time` and `duration` as separate events; it is
embedded at `https://bingeapi.st/embed/...` with its own episode list and auto-next turned off so the app stays in charge of episodes. The
docs do not state the exact origin its player posts from; `https://bingeapi.st` is assumed and more can be allowed with
`NEXT_PUBLIC_BINGEAPI_EXTRA_ORIGINS`. If messages from it show as `origin_not_allowed` in **Copy diagnostics**, add the origin shown there.

**Health monitor (diagnostics only).** The player still watches each source's health (load, silence, stalls, buffering, fatal errors), but
only records what it sees: in the browser console (`console.debug`), on `/watch/debug`, and through `onFailure`. It never switches source,
shows a banner, or touches the player. Automatic switching still exists behind `autoSwitch` on `VideoPlayer` (off by default, not used by
the watch page) in case you want it later. A video that is slow to load, or waiting for a click, is never treated as a fault.

Timeouts for that monitor can be tuned with `NEXT_PUBLIC_FAILOVER_*_MS`.

## Verify the Vidy integration (do this before Phase 3)

1. `npm run dev`, then open **`/watch/debug`**.
2. Load a title, press play inside the player, seek, pause.
3. The checks panel should go green: messages arrive, origin is allowed, they come from our iframe window,
   `timeupdate` carries `currentTime` and `duration`, updates arrive steadily, and `play`/`pause` fire.
4. If nothing arrives, the message log shows what was received and why it was rejected. If the origin shown differs
   from `vidy.st` / `www.vidy.st`, add it to `NEXT_PUBLIC_VIDY_EXTRA_ORIGINS`.

What the docs state: events are JSON strings posted to `window.parent`; `timeupdate`, `play`, `pause`, `ended` carry
`currentTime` and `duration`; `MEDIA_DATA` carries local history. Not documented, and therefore verified by the debug
page rather than assumed: the units (treated as seconds), the update cadence, and whether events include
season/episode. Episode-changing player flags (`nextEpisode`, `episodeSelector`, `autoplayNextEpisode`) are left off so
the parent page's episode state cannot drift from what is playing.

## Architecture

```
src/
  app/              pages: / · explore · movie/[id] · tv/[id] · watch/[id] · watch/debug
                    login · watchlist · history · profile · auth/callback · api/history · actions/
  proxy.ts          refreshes the Supabase session; 307s signed-out visitors away from account pages
  components/       navigation · movie · home · player (VideoPlayer, WatchClient, PlayerDebug) · ui
  lib/
    tmdb/           server-only client, Zod schemas, normalizers, cached service (the only TMDB entry point)
    streaming/      Vidy URL builder + message parser/validator (client-safe, unit-tested)
    subtitles/      reserved: provider interface (Phase 3), independent of Vidy
    supabase/       server client, session proxy, getCurrentUser/requireUser (getClaims verifies the JWT)
    library/        server-only data access: watch history, watchlist, profile; shared Zod schemas; resume rules
    ai/ cache/      reserved for later phases
  stores/           playerStore (live playback state) · progressStore (persisted progress)
  hooks/            useProgressRecorder · useProgressHydrated
```

- **TMDB**: every response is validated with Zod and normalized to UI types. Malformed list entries are dropped rather
  than failing the page. Results are cached with `use cache` (`hours` for catalogue data, `minutes` for search).
- **VideoPlayer**: wraps the active provider's iframe, never touches its DOM, accepts messages only from allowed origins *and* from the
  iframe's own window, and exposes validated events. The embed URL is fixed per mount so progress saves never reload
  the player.
- **Progress**: `useProgressRecorder` writes to Supabase through `POST /api/history` when signed in, otherwise to
  `localStorage` (Zustand). The route validates origin, content type, session, a 60 requests/minute limit and the body
  (Zod) before touching the database.
- **Player state**: `usePlayerStore` holds the current timestamp, which is what Catch Me Up will read.

## Not built yet

Assistant, smart discovery and smart resume (Phase 4). Also not included: password reset, social login, account deletion, and a Redis-backed rate limiter.

## Interface notes

- **Watch page:** the player's width is limited by the window's height (`PLAYER_WIDTH` in `WatchClient.tsx`), so the whole picture, the title
  and the Catch me up button are visible without scrolling at any window size. A blurred copy of the artwork glows behind it.
- **Header:** fixed to the top. It floats transparently over the banner on the home, movie and series pages and turns into frosted glass
  once the page scrolls (and is always solid elsewhere). Press `/` anywhere to search.
- **Home banner:** rotates through the top five trending titles every 8 s. It pauses while hovered or focused, never auto-rotates with
  `prefers-reduced-motion`, and ends in a fade; nothing is pulled up over it.
- **Hover:** posters lift, zoom, get an amber ring and a play button, and their neighbours dim. Keyboard focus triggers the same effects
  through the `card-on` variant in `globals.css`.
- **Tailwind caveat:** never build class names by joining strings (`${x}:opacity-100`). Tailwind only generates CSS for class names it can
  read literally, so the style silently does nothing. A test (`src/test/tailwind-classes.test.ts`) fails if that happens.
- `NEXT_IMAGES_UNOPTIMIZED=true` serves artwork straight from TMDB instead of through the Next.js image optimizer.

## Next.js notes

`partialPrefetching` is on, so request data such as cookies can resolve during a runtime prerender. Code that reads the clock after it
(the Supabase client checks token expiry with `Date.now()`) must come after `await io()` from `next/cache`, or Next raises
"unstable value `Date.now()` while prerendering" for signed-in visitors. `createClient()` in `lib/supabase/server.ts` does this for every
Supabase call, and a test guards the order. If you add other code that reads time or randomness after cookies or headers, do the same.

## Known limitations

- Invalid ids like `/movie/abc` render a not-found view but respond with HTTP 200 because the page streams.
- Catch Me Up cannot pause the player (neither provider documents a pause command), so the video keeps playing while you read.
- Recaps come from subtitles, which carry speech and sound cues but not visuals, so they can miss events with no dialogue. The
  prompt tells the model to say when something is unclear.
- Subtitle sync is checked heuristically (length match and a timing margin). A subtitle file that is off by more than the margin
  but has the right length is not detected.
- Check OpenSubtitles' API terms for your use (caching subtitle text and sending dialogue to an AI service) before launch.
- Catch Me Up was verified with mocked OpenSubtitles and Gemini/Anthropic services (HTTP shapes follow their documentation), not against
  the live services. Try one title end to end after setting your keys.
- The health monitor is covered by tests using simulated clocks and the real Vidy adapter (including high-rate position updates);
  it has not been observed against the live service beyond your own testing.
- The rate limiter is in memory per server instance, so on serverless it is best-effort. Use Upstash for hard limits.
- Authentication flows were verified by type-checking, a production build and request-level tests of the guards. They have
  not been exercised against a live Supabase project.
- The `*` after `autoplay`/`fullscreen` in the iframe `allow` attribute follows Vidy's docs exactly.
