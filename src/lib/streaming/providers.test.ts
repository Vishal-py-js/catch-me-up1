import { describe, expect, it } from "vitest";
import { vidyProvider } from "./providers/vidy";
import { PROVIDERS, listProviders, resolveProviderChain } from "./config";
import { buildBingeApiUrl, createBingeApiParser, supportsBingeApi } from "./providers/bingeapi";
import { PREFERENCE_TTL_MS, getPreferredProvider, rememberProvider } from "./preference";
import type { PlaybackTarget, StreamingProvider } from "./types";

describe("Vidy adapter", () => {
  it("passes the start position in the URL and turns MEDIA_DATA into liveness", () => {
    expect(vidyProvider.resume).toBe("url");
    expect(vidyProvider.buildUrl({ type: "movie", tmdbId: 5 }, { startAt: 90, color: "E3A43A" })).toBe(
      "https://vidy.st/movie/5?color=E3A43A&progress=90",
    );
    const p = vidyProvider.createParser();
    expect(p.parse(JSON.stringify({ type: "MEDIA_DATA", data: "{}" }), "https://vidy.st")).toEqual({
      ok: true,
      message: { kind: "alive", detail: "MEDIA_DATA" },
    });
    expect(p.parse(JSON.stringify({ event: "timeupdate", currentTime: 3, duration: 10 }), "https://www.vidy.st")).toMatchObject({
      ok: true,
      message: { kind: "player", event: "timeupdate" },
    });
  });

  it("supports every title", () => {
    expect(vidyProvider.supports({ type: "tv", tmdbId: 1, season: 0, episode: 1 })).toBe(true);
  });
});

describe("resolveProviderChain", () => {
  const movie: PlaybackTarget = { type: "movie", tmdbId: 1 };
  const special: PlaybackTarget = { type: "tv", tmdbId: 1, season: 0, episode: 1 };
  const stub = (id: string, supports: StreamingProvider["supports"] = () => true): StreamingProvider => ({ ...vidyProvider, id, label: id, supports });
  const registry = { a: stub("a"), b: stub("b"), c: stub("c", (t) => t.type === "movie") };
  const ids = (chain: StreamingProvider[]) => chain.map((p) => p.id);

  it("ships with Vidy and BingeAPI, in that order", () => {
    expect(Object.keys(PROVIDERS)).toEqual(["vidy", "bingeapi"]);
    expect(ids(resolveProviderChain(movie))).toEqual(["vidy", "bingeapi"]);
    expect(ids(resolveProviderChain(movie, "vidy, nonsense"))).toEqual(["vidy"]);
    expect(ids(resolveProviderChain(movie, "bingeapi,vidy"))).toEqual(["bingeapi", "vidy"]);
  });

  it("lists every source for the tabs, marking the ones that cannot play the title", () => {
    const tv = (season: number): PlaybackTarget => ({ type: "tv", tmdbId: 1, season, episode: 1 });
    expect(listProviders(movie).map((p) => [p.provider.id, p.supported])).toEqual([["vidy", true], ["bingeapi", true]]);
    expect(listProviders(tv(0)).map((p) => [p.provider.id, p.supported])).toEqual([["vidy", true], ["bingeapi", false]]); // specials
    expect(listProviders(tv(2)).every((p) => p.supported)).toBe(true);
    expect(listProviders(movie, "bingeapi").map((p) => p.provider.id)).toEqual(["bingeapi"]);
  });

  it("falls back to the defaults for empty or unknown configuration", () => {
    for (const order of [undefined, "", "garbage", "nope"]) {
      expect(ids(resolveProviderChain(movie, order, null, registry, ["a", "b"]))).toEqual(["a", "b"]);
    }
  });

  it("honours configured order, drops unknown ids and duplicates", () => {
    expect(ids(resolveProviderChain(movie, "b, nope,a,b", null, registry, ["a"]))).toEqual(["b", "a"]);
    expect(ids(resolveProviderChain(movie, "constructor,toString", null, registry, ["a"]))).toEqual(["a"]);
  });

  it("skips providers that cannot play the target", () => {
    expect(ids(resolveProviderChain(special, "a,c,b", null, registry))).toEqual(["a", "b"]);
  });

  it("moves a remembered fallback to the front, if it can play the target", () => {
    expect(ids(resolveProviderChain(movie, "a,b,c", "c", registry))).toEqual(["c", "a", "b"]);
    expect(ids(resolveProviderChain(special, "a,b,c", "c", registry))).toEqual(["a", "b"]);
    expect(ids(resolveProviderChain(movie, "a,b", "unknown", registry))).toEqual(["a", "b"]);
  });
});

describe("provider preference", () => {
  function fakeStorage() {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  }
  it("remembers a fallback until it expires", () => {
    const s = fakeStorage();
    const t = 1_000_000;
    expect(getPreferredProvider(t, s)).toBeNull();
    rememberProvider("other", t, s);
    expect(getPreferredProvider(t + PREFERENCE_TTL_MS - 1, s)).toBe("other");
    expect(getPreferredProvider(t + PREFERENCE_TTL_MS + 1, s)).toBeNull();
    expect(getPreferredProvider(t, s)).toBeNull(); // expired entry was cleared
  });
  it("ignores corrupt or malicious storage and works without storage", () => {
    const s = fakeStorage();
    s.setItem("lumen:provider:v1", "{nope");
    expect(getPreferredProvider(1, s)).toBeNull();
    s.setItem("lumen:provider:v1", JSON.stringify({ id: "<script>", until: 9e15 }));
    expect(getPreferredProvider(1, s)).toBeNull();
    expect(getPreferredProvider(1, null)).toBeNull();
    expect(() => rememberProvider("vidy", 1, null)).not.toThrow();
  });
});

describe("Vidy adapter with the real message stream", () => {
  const msg = (data: object) => JSON.stringify({ type: "PLAYER_EVENT", data });

  it("collapses the duplicate position report Vidy sends for every tick", () => {
    const p = vidyProvider.createParser();
    const a = p.parse(msg({ event: "timeupdate", currentTime: 4267.364709, duration: 9948 }), "https://www.vidy.st");
    const b = p.parse(msg({ event: "timeupdate", timestamp: 4267.364709, duration: 9948.021 }), "https://www.vidy.st");
    const c = p.parse(msg({ event: "timeupdate", currentTime: 4267.629109, duration: 9948 }), "https://www.vidy.st");
    const d = p.parse(msg({ event: "timeupdate", timestamp: 4267.629109, duration: 9948.021 }), "https://www.vidy.st");
    expect(a).toMatchObject({ ok: true, message: { kind: "player", currentTime: 4267.364709 } });
    expect(b).toEqual({ ok: true, message: { kind: "alive", detail: "duplicate" } }); // still proves the player is alive
    expect(c).toMatchObject({ ok: true, message: { kind: "player", currentTime: 4267.629109 } });
    expect(d).toMatchObject({ ok: true, message: { kind: "alive", detail: "duplicate" } });
  });

  it("never drops a genuine change of state or a seek back to the same time", () => {
    const p = vidyProvider.createParser();
    const o = "https://www.vidy.st";
    expect(p.parse(msg({ event: "timeupdate", currentTime: 50 }), o)).toMatchObject({ message: { kind: "player" } });
    expect(p.parse(msg({ event: "pause", timestamp: 50 }), o)).toMatchObject({ message: { kind: "player", event: "pause" } });
    expect(p.parse(msg({ event: "play", timestamp: 50 }), o)).toMatchObject({ message: { kind: "player", event: "play" } });
    expect(p.parse(msg({ event: "timeupdate", currentTime: 50 }), o)).toMatchObject({ message: { kind: "player", event: "timeupdate" } }); // same time after a play is real
    expect(p.parse(msg({ event: "timeupdate", currentTime: 51 }), o)).toMatchObject({ message: { kind: "player" } });
  });
});

const ORIGIN = "https://bingeapi.st";
const bmsg = (event: string, info?: unknown) => ({ source: "bingeapi_player", event, info });
const bparser = () => createBingeApiParser(() => [ORIGIN]);

describe("BingeAPI parser", () => {
  it("maps time + duration events into neutral player events", () => {
    const p = bparser();
    expect(p.parse(bmsg("duration", 7200), ORIGIN)).toEqual({ ok: true, message: { kind: "duration", seconds: 7200 } });
    expect(p.parse(bmsg("time", 125.4), ORIGIN)).toEqual({ ok: true, message: { kind: "player", event: "timeupdate", currentTime: 125.4, duration: 7200 } });
  });
  it("carries the last known time into play/pause/ended and treats seek as the new position", () => {
    const p = bparser();
    p.parse(bmsg("time", 60), ORIGIN);
    for (const e of ["play", "pause", "ended"] as const) expect(p.parse(bmsg(e, null), ORIGIN)).toMatchObject({ message: { kind: "player", event: e, currentTime: 60 } });
    p.parse(bmsg("seek", 300), ORIGIN);
    expect(p.parse(bmsg("pause", null), ORIGIN)).toMatchObject({ message: { currentTime: 300 } });
  });
  it("classifies buffering, errors and housekeeping events", () => {
    const p = bparser();
    expect(p.parse(bmsg("buffering", true), ORIGIN)).toEqual({ ok: true, message: { kind: "buffering", buffering: true } });
    expect(p.parse(bmsg("error", "All servers failed"), ORIGIN)).toMatchObject({ message: { kind: "error", fatal: true } });
    expect(p.parse(bmsg("error", "Server Sirius failed, trying next"), ORIGIN)).toMatchObject({ message: { fatal: false } });
    for (const e of ["volume", "mute", "unmute", "fullscreen", "exitfullscreen", "serverchange"]) expect(p.parse(bmsg(e, null), ORIGIN)).toMatchObject({ ok: true, message: { kind: "alive" } });
  });
  it("rejects bad origins, shapes, sources and values", () => {
    const p = bparser();
    expect(p.parse(bmsg("time", 1), "https://evil.example")).toMatchObject({ ok: false, reason: "origin_not_allowed" });
    expect(p.parse(JSON.stringify(bmsg("time", 1)), ORIGIN)).toMatchObject({ ok: false, reason: "not_an_object" });
    expect(p.parse({ source: "other", event: "time", info: 1 }, ORIGIN)).toMatchObject({ ok: false, reason: "wrong_source" });
    expect(p.parse(bmsg("time", -1), ORIGIN)).toMatchObject({ ok: false, reason: "invalid_payload" });
    expect(p.parse(bmsg("duration", 0), ORIGIN)).toMatchObject({ ok: false, reason: "invalid_payload" });
    expect(p.parse(bmsg("teleport", 1), ORIGIN)).toMatchObject({ ok: false, reason: "unrecognized_message" });
  });
  it("keeps state per parser instance", () => {
    const a = bparser();
    a.parse(bmsg("duration", 100), ORIGIN);
    expect(bparser().parse(bmsg("time", 1), ORIGIN)).toMatchObject({ message: { duration: null } });
  });
});

describe("BingeAPI URLs", () => {
  it("builds movie and tv routes, leaving resume to us and keeping episode control in the app", () => {
    expect(buildBingeApiUrl({ type: "movie", tmdbId: 27205 }, { color: "e3a43a" })).toBe("https://bingeapi.st/embed/movie/27205?resume=0&autoplay=1&color=E3A43A");
    expect(buildBingeApiUrl({ type: "tv", tmdbId: 1396, season: 1, episode: 2 })).toBe("https://bingeapi.st/embed/tv/1396/1/2?resume=0&autoplay=1&episodes=0&next=0&autonext=0");
  });
  it("does not support specials and rejects bad input", () => {
    expect(supportsBingeApi({ type: "tv", tmdbId: 1, season: 0, episode: 1 })).toBe(false);
    expect(supportsBingeApi({ type: "movie", tmdbId: 1 })).toBe(true);
    expect(() => buildBingeApiUrl({ type: "movie", tmdbId: -1 })).toThrow();
    expect(() => buildBingeApiUrl({ type: "movie", tmdbId: 1 }, { color: "red" })).toThrow();
  });
});
