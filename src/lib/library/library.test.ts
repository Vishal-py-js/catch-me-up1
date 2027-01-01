import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/auth/redirect";
import { rateLimit, resetRateLimits } from "@/lib/rate-limit";
import { isResumable, parseProgressKey, progressKey } from "./resume";
import { toRow } from "./rows";
import { historyRequestSchema, progressInputSchema } from "./schemas";

const movie = {
  mediaType: "movie" as const,
  tmdbId: 42,
  season: null,
  episode: null,
  title: "A Movie",
  posterPath: "/abc.jpg",
  backdropPath: null,
  position: 120.7,
  duration: 7200,
};

describe("safeNextPath", () => {
  it("keeps same-site paths with query and hash", () => {
    expect(safeNextPath("/movie/42?x=1#a")).toBe("/movie/42?x=1#a");
  });
  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "movie/42",
    "/login",
    "/auth/callback?next=/",
    "/a\r\nSet-Cookie: x=1",
    "",
    null,
    undefined,
  ])("rejects %s", (input) => {
    expect(safeNextPath(input as string | null | undefined)).toBe("/");
  });
});

describe("rateLimit", () => {
  it("allows up to the limit, then blocks until the window resets", () => {
    resetRateLimits();
    const t = 1_000_000;
    for (let i = 0; i < 3; i++) expect(rateLimit("k", 3, 60_000, t).ok).toBe(true);
    const blocked = rateLimit("k", 3, 60_000, t + 1000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(59);
    expect(rateLimit("k", 3, 60_000, t + 60_001).ok).toBe(true);
    expect(rateLimit("other", 3, 60_000, t).ok).toBe(true);
  });
});

describe("progress keys and resume rules", () => {
  it("round-trips keys and rejects malformed ones", () => {
    expect(parseProgressKey(progressKey("movie", 42))).toEqual({ mediaType: "movie", tmdbId: 42, season: null, episode: null });
    expect(parseProgressKey(progressKey("tv", 7, 2, 5))).toEqual({ mediaType: "tv", tmdbId: 7, season: 2, episode: 5 });
    for (const bad of ["", "movie:", "movie:abc", "tv:1:2", "tv:1:2:3:4", "movie:1; drop table", "x".repeat(100)]) {
      expect(parseProgressKey(bad)).toBeNull();
    }
  });
  it("resumes only meaningful, unfinished positions", () => {
    expect(isResumable({ position: 5, duration: 100 })).toBe(false);
    expect(isResumable({ position: 50, duration: 100 })).toBe(true);
    expect(isResumable({ position: 96, duration: 100 })).toBe(false);
    expect(isResumable({ position: 50, duration: 100, completed: true })).toBe(false);
    expect(isResumable({ position: 50, duration: 0 })).toBe(true);
  });
});

describe("progressInputSchema", () => {
  it("accepts valid movie and tv entries", () => {
    expect(progressInputSchema.safeParse(movie).success).toBe(true);
    expect(progressInputSchema.safeParse({ ...movie, mediaType: "tv", season: 1, episode: 2 }).success).toBe(true);
  });
  it("enforces season/episode rules, bounds and path format", () => {
    expect(progressInputSchema.safeParse({ ...movie, season: 1, episode: 1 }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...movie, mediaType: "tv" }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...movie, position: -1 }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...movie, position: Number.NaN }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...movie, position: 10 ** 9 }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...movie, tmdbId: 0 }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...movie, title: "   " }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...movie, posterPath: "https://evil/x.jpg" }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...movie, posterPath: "/a/../b" }).success).toBe(false);
  });
  it("limits request shapes", () => {
    expect(historyRequestSchema.safeParse({ entry: movie }).success).toBe(true);
    expect(historyRequestSchema.safeParse({ entries: [movie], import: true }).success).toBe(true);
    expect(historyRequestSchema.safeParse({ entries: [movie] }).success).toBe(false);
    expect(historyRequestSchema.safeParse({ entries: Array(201).fill(movie), import: true }).success).toBe(false);
    expect(historyRequestSchema.safeParse({ entries: [], import: true }).success).toBe(false);
  });
});

describe("toRow", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const parsed = progressInputSchema.parse(movie);
  it("floors seconds, zeroes season/episode for movies and never trusts client user ids", () => {
    const row = toRow("user-1", parsed, now);
    expect(row).toMatchObject({ user_id: "user-1", season: 0, episode: 0, position_seconds: 120, duration_seconds: 7200, completed: false });
    expect(row.last_watched_at).toBe(new Date(now).toISOString());
  });
  it("marks completion from the ratio or an explicit flag", () => {
    expect(toRow("u", { ...parsed, position: 6900 }, now).completed).toBe(true);
    expect(toRow("u", { ...parsed, position: 10, completed: true }, now).completed).toBe(true);
  });
  it("keeps import timestamps but clamps the future", () => {
    expect(toRow("u", { ...parsed, watchedAt: now - 86_400_000 }, now).last_watched_at).toBe(new Date(now - 86_400_000).toISOString());
    expect(toRow("u", { ...parsed, watchedAt: now + 86_400_000 }, now).last_watched_at).toBe(new Date(now).toISOString());
  });
});
