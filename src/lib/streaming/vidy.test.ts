import { describe, expect, it } from "vitest";
import { buildVidyUrl, parseVidyMessage } from "./vidy";

const ORIGIN = "https://www.vidy.st";
const ALLOWED = ["https://vidy.st", "https://www.vidy.st"];
const parse = (data: unknown, origin = ORIGIN) => parseVidyMessage(data, origin, ALLOWED);

describe("parseVidyMessage", () => {
  it("parses the documented timeupdate payload", () => {
    const result = parse(JSON.stringify({ event: "timeupdate", currentTime: 1800.5, duration: 7200 }));
    expect(result).toEqual({
      ok: true,
      message: { kind: "player", event: "timeupdate", currentTime: 1800.5, duration: 7200 },
    });
  });

  it.each(["play", "pause", "ended"] as const)("parses %s", (event) => {
    const result = parse(JSON.stringify({ event, currentTime: 10, duration: 100 }));
    expect(result.ok && result.message).toMatchObject({ kind: "player", event });
  });

  it("accepts extra fields and numeric strings", () => {
    const result = parse(JSON.stringify({ event: "timeupdate", currentTime: "42.5", duration: "100", extra: 1 }));
    expect(result.ok && result.message).toMatchObject({ currentTime: 42.5, duration: 100 });
  });

  it("returns null duration when missing or zero", () => {
    const missing = parse(JSON.stringify({ event: "play", currentTime: 0 }));
    const zero = parse(JSON.stringify({ event: "play", currentTime: 0, duration: 0 }));
    expect(missing.ok && missing.message).toMatchObject({ duration: null });
    expect(zero.ok && zero.message).toMatchObject({ duration: null });
  });

  it("parses MEDIA_DATA without retaining its contents", () => {
    const result = parse(JSON.stringify({ type: "MEDIA_DATA", data: '{"a":1}' }));
    expect(result).toEqual({ ok: true, message: { kind: "media_data", bytes: 7 } });
  });

  it("rejects disallowed origins before anything else", () => {
    const payload = JSON.stringify({ event: "timeupdate", currentTime: 1, duration: 2 });
    expect(parse(payload, "https://evil.example")).toMatchObject({ ok: false, reason: "origin_not_allowed" });
    expect(parse(payload, "http://vidy.st")).toMatchObject({ ok: false, reason: "origin_not_allowed" });
  });

  it("rejects non-string, invalid JSON and unknown messages", () => {
    expect(parse({ event: "timeupdate" })).toMatchObject({ ok: false, reason: "not_a_string" });
    expect(parse("{nope")).toMatchObject({ ok: false, reason: "invalid_json" });
    expect(parse('"hello"')).toMatchObject({ ok: false, reason: "unrecognized_message" });
    expect(parse(JSON.stringify({ event: "volumechange", currentTime: 1 }))).toMatchObject({
      ok: false,
      reason: "unrecognized_message",
    });
  });

  it("rejects invalid timestamps", () => {
    for (const currentTime of [-1, "abc", null, Number.POSITIVE_INFINITY.toString()]) {
      const result = parse(JSON.stringify({ event: "timeupdate", currentTime, duration: 10 }));
      expect(result).toMatchObject({ ok: false, reason: "invalid_payload" });
    }
    expect(parse(JSON.stringify({ event: "timeupdate", duration: 10 }))).toMatchObject({
      ok: false,
      reason: "invalid_payload",
    });
  });
});

describe("buildVidyUrl", () => {
  it("builds movie and tv routes from TMDB ids", () => {
    expect(buildVidyUrl({ type: "movie", tmdbId: 315162 })).toBe("https://vidy.st/movie/315162");
    expect(buildVidyUrl({ type: "tv", tmdbId: 1396, season: 1, episode: 2 })).toBe("https://vidy.st/tv/1396/1/2");
  });

  it("adds documented query flags", () => {
    const url = buildVidyUrl({ type: "movie", tmdbId: 315162 }, { color: "dc2626", progress: 90.9, autoplay: true });
    expect(url).toBe("https://vidy.st/movie/315162?color=DC2626&progress=90&autoplay=true");
  });

  it("omits tv-only flags for movies and ignores zero progress", () => {
    const url = buildVidyUrl({ type: "movie", tmdbId: 1 }, { progress: 0, nextEpisode: true });
    expect(url).toBe("https://vidy.st/movie/1");
  });

  it("rejects bad input", () => {
    expect(() => buildVidyUrl({ type: "movie", tmdbId: -1 })).toThrow();
    expect(() => buildVidyUrl({ type: "movie", tmdbId: 1 }, { color: "red" })).toThrow();
  });
});

describe("parseVidyMessage: other message shapes players in this family use", () => {
  const wrapped = (data: object) => JSON.stringify({ type: "PLAYER_EVENT", data });

  it("reads events wrapped as { type: 'PLAYER_EVENT', data: { event, currentTime, duration } }", () => {
    expect(parse(wrapped({ event: "timeupdate", currentTime: 120.5, duration: 7200, progress: 1.6, id: "299534", mediaType: "movie", timestamp: 1 }))).toEqual({
      ok: true,
      message: { kind: "player", event: "timeupdate", currentTime: 120.5, duration: 7200 },
    });
    for (const event of ["play", "pause", "ended"]) {
      expect(parse(wrapped({ event, currentTime: 5, duration: 10 }))).toMatchObject({ ok: true, message: { kind: "player", event } });
    }
  });

  it("treats 'seeked' as a position report", () => {
    expect(parse(JSON.stringify({ event: "seeked", currentTime: 600, duration: 7200 }))).toMatchObject({
      ok: true,
      message: { kind: "player", event: "timeupdate", currentTime: 600 },
    });
    expect(parse(wrapped({ event: "seeked", currentTime: 30 }))).toMatchObject({ ok: true, message: { event: "timeupdate", currentTime: 30 } });
  });

  it("accepts MEDIA_DATA whether its data is a string or an object, without keeping the contents", () => {
    expect(parse(JSON.stringify({ type: "MEDIA_DATA", data: { "movie-1": { progress: { watched: 5 } } } }))).toMatchObject({ ok: true, message: { kind: "media_data" } });
    expect(parse(JSON.stringify({ type: "MEDIA_DATA", data: "{}" }))).toMatchObject({ ok: true, message: { kind: "media_data", bytes: 2 } });
  });

  it("still rejects wrapped messages with bad numbers, and unknown wrapper types", () => {
    expect(parse(wrapped({ event: "timeupdate", currentTime: -1, duration: 10 }))).toMatchObject({ ok: false, reason: "invalid_payload" });
    expect(parse(wrapped({ event: "timeupdate", duration: 10 }))).toMatchObject({ ok: false, reason: "invalid_payload" });
    expect(parse(JSON.stringify({ type: "SOMETHING_ELSE", data: { event: "timeupdate", currentTime: 1 } }))).toMatchObject({ ok: false, reason: "unrecognized_message" });
    expect(parse(JSON.stringify({ type: "PLAYER_EVENT", data: "nope" }))).toMatchObject({ ok: false, reason: "unrecognized_message" });
  });
});

/** Messages captured from a real Vidy session (diagnostics from a developer's machine). */
describe("parseVidyMessage: captured real-world messages", () => {
  const real = {
    playTimestamp: '{"type":"PLAYER_EVENT","data":{"event":"play","timestamp":0.006564,"duration":9948.021,"progress":0.00006598297289480993,"type":"movie","id":"693134","season":1,"episode":1}}',
    tickTimestamp: '{"type":"PLAYER_EVENT","data":{"event":"timeupdate","timestamp":4267.364709,"duration":9948.021,"progress":42.896619428125454,"type":"movie","id":"693134","season":1,"episode":1}}',
    tickCurrentTime: '{"type":"PLAYER_EVENT","data":{"event":"timeupdate","currentTime":4267.364709,"duration":9948,"id":"693134","mediaType":"movie","season":1,"episode":1}}',
    mediaData: '{"type":"MEDIA_DATA","data":"{\\"tv-1396\\":{\\"poster\\":\\"https://image.tmdb.org/t/p/w300/x.jpg\\"}}"}',
  };

  it("reads the position from `timestamp` when there is no `currentTime` (this is how play/pause/ended arrive)", () => {
    expect(parse(real.playTimestamp)).toEqual({ ok: true, message: { kind: "player", event: "play", currentTime: 0.006564, duration: 9948.021 } });
    expect(parse(real.tickTimestamp)).toMatchObject({ ok: true, message: { kind: "player", event: "timeupdate", currentTime: 4267.364709 } });
    for (const event of ["pause", "ended"]) {
      expect(parse(JSON.stringify({ type: "PLAYER_EVENT", data: { event, timestamp: 100.5, duration: 200 } }))).toMatchObject({ ok: true, message: { event, currentTime: 100.5 } });
    }
  });

  it("still reads `currentTime` when present, and prefers it", () => {
    expect(parse(real.tickCurrentTime)).toMatchObject({ ok: true, message: { currentTime: 4267.364709, duration: 9948 } });
    expect(parse(JSON.stringify({ event: "timeupdate", currentTime: 10, timestamp: 99, duration: 100 }))).toMatchObject({ message: { currentTime: 10 } });
  });

  it("does not mistake a wall-clock `timestamp` (epoch milliseconds) for a playback position", () => {
    expect(parse(JSON.stringify({ type: "PLAYER_EVENT", data: { event: "timeupdate", timestamp: 1766572611509, duration: 100 } }))).toMatchObject({ ok: false, reason: "invalid_payload" });
    expect(parse(JSON.stringify({ type: "PLAYER_EVENT", data: { event: "timeupdate", timestamp: -3, duration: 100 } }))).toMatchObject({ ok: false, reason: "invalid_payload" });
    expect(parse(JSON.stringify({ type: "PLAYER_EVENT", data: { event: "timeupdate", timestamp: "soon", duration: 100 } }))).toMatchObject({ ok: false, reason: "invalid_payload" });
  });

  it("accepts the heartbeat", () => {
    expect(parse(real.mediaData)).toMatchObject({ ok: true, message: { kind: "media_data" } });
  });
});
