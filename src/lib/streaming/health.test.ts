import { describe, expect, it } from "vitest";
import { DEFAULT_FAILOVER_CONFIG as cfg, checkHealth, initHealth, markLoaded, reduceHealth, type HealthState } from "./health";
import type { ProviderMessage } from "./types";

const T0 = 1_000_000;
const play = (t = 0): ProviderMessage => ({ kind: "player", event: "play", currentTime: t, duration: 100 });
const tick = (t: number): ProviderMessage => ({ kind: "player", event: "timeupdate", currentTime: t, duration: 100 });
const apply = (s: HealthState, m: ProviderMessage, at: number) => reduceHealth(s, m, at);
const loaded = (expect_ = true, at = T0 + 1000) => markLoaded(initHealth(T0, expect_), at);

describe("checkHealth", () => {
  it("fails when the iframe never loads", () => {
    const s = initHealth(T0, false);
    expect(checkHealth(s, T0 + cfg.loadTimeoutMs, cfg)).toBeNull();
    expect(checkHealth(s, T0 + cfg.loadTimeoutMs + 1, cfg)).toEqual({ reason: "load_timeout" });
  });

  it("does not hit the load timeout once loaded", () => {
    expect(checkHealth(loaded(false), T0 + 60_000, cfg)).toBeNull();
  });

  it("fails when a loaded player never says anything, but only if autoplay is expected", () => {
    expect(checkHealth(loaded(true), T0 + 1000 + cfg.silenceTimeoutMs + 1, cfg)).toEqual({ reason: "silent" });
    expect(checkHealth(loaded(false), T0 + 1000 + cfg.silenceTimeoutMs + 1, cfg)).toBeNull();
  });

  it("a page that is alive but has not started playing is never a failure, however long it takes", () => {
    let s = loaded(true);
    s = apply(s, { kind: "alive", detail: "MEDIA_DATA" }, T0 + 2000);
    for (const minutes of [1, 5, 30, 120]) expect(checkHealth(s, T0 + 1000 + minutes * 60_000, cfg)).toBeNull();
  });

  it("keeps a slow-loading or click-to-play video quiet even with heartbeats arriving the whole time", () => {
    let s = loaded(true);
    let now = T0 + 1000;
    for (let i = 0; i < 600; i++) {
      now += 1000;
      s = apply(s, { kind: "alive", detail: "MEDIA_DATA" }, now); // a heartbeat every second for ten minutes, no play
      expect(checkHealth(s, now, cfg)).toBeNull();
    }
    expect(s.everPlayed).toBe(false);
  });

  it("is also quiet when no autoplay is expected (player may await a click)", () => {
    let s = loaded(false);
    s = apply(s, { kind: "alive" }, T0 + 2000);
    expect(checkHealth(s, T0 + 10 * 60_000, cfg)).toBeNull();
  });

  it("stays healthy while the position advances", () => {
    let s = apply(loaded(true), play(0), T0 + 2000);
    for (let i = 1; i <= 60; i++) s = apply(s, tick(i), T0 + 2000 + i * 1000);
    expect(s.status).toBe("playing");
    expect(checkHealth(s, T0 + 2000 + 61_000, cfg)).toBeNull();
  });

  it("detects a stall: playing but the position stops advancing", () => {
    let s = apply(loaded(true), play(0), T0 + 2000);
    s = apply(s, tick(1), T0 + 3000);
    s = apply(s, tick(2), T0 + 4000);
    expect(checkHealth(s, T0 + 4000 + cfg.stallTimeoutMs, cfg)).toBeNull();
    expect(checkHealth(s, T0 + 4000 + cfg.stallTimeoutMs + 1, cfg)).toEqual({ reason: "stalled" });
  });

  it("detects a frozen position even when updates keep arriving", () => {
    let s = apply(loaded(true), play(50), T0 + 2000);
    for (let i = 1; i <= 15; i++) s = apply(s, tick(50), T0 + 2000 + i * 1000);
    expect(checkHealth(s, T0 + 2000 + 15_000, cfg)).toEqual({ reason: "stalled" });
  });

  it("never reports a stall while paused or after the end", () => {
    let s = apply(loaded(true), play(0), T0 + 2000);
    s = apply(s, { kind: "player", event: "pause", currentTime: 10, duration: 100 }, T0 + 3000);
    expect(checkHealth(s, T0 + 600_000, cfg)).toBeNull();
    s = apply(s, { kind: "player", event: "ended", currentTime: 100, duration: 100 }, T0 + 4000);
    expect(checkHealth(s, T0 + 900_000, cfg)).toBeNull();
  });

  it("treats a seek as progress", () => {
    let s = apply(loaded(true), play(0), T0 + 2000);
    s = apply(s, tick(1), T0 + 3000);
    s = apply(s, tick(3000), T0 + 20_000); // viewer jumped far ahead
    expect(checkHealth(s, T0 + 20_000 + cfg.stallTimeoutMs, cfg)).toBeNull();
  });

  it("a lone first timeupdate does not count as playing (player may just report where it waits)", () => {
    const s = apply(loaded(true), tick(30), T0 + 2000);
    expect(s.status).toBe("idle");
    expect(s.everPlayed).toBe(false);
    expect(checkHealth(s, T0 + 1000 + cfg.silenceTimeoutMs + 1, cfg)).toBeNull(); // not silent: it spoke
  });

  it("detects stuck buffering and clears it when buffering ends", () => {
    let s = apply(loaded(true), play(0), T0 + 2000);
    s = apply(s, { kind: "buffering", buffering: true }, T0 + 3000);
    s = apply(s, { kind: "alive" }, T0 + 5000); // other traffic must not reset the clock
    expect(checkHealth(s, T0 + 3000 + cfg.bufferingTimeoutMs + 1, cfg)).toEqual({ reason: "buffering_timeout" });
    s = apply(s, { kind: "buffering", buffering: false }, T0 + 6000);
    s = apply(s, tick(1), T0 + 6500);
    s = apply(s, tick(2), T0 + 7500);
    expect(checkHealth(s, T0 + 8000, cfg)).toBeNull();
  });

  it("fails immediately on a fatal provider error but ignores informational ones", () => {
    const ok = apply(loaded(true), { kind: "error", message: "server 1 failed", fatal: false }, T0 + 2000);
    expect(checkHealth(ok, T0 + 2500, cfg)).toBeNull();
    const bad = apply(loaded(true), { kind: "error", message: "No sources", fatal: true }, T0 + 2000);
    expect(checkHealth(bad, T0 + 2001, cfg)).toEqual({ reason: "provider_error", detail: "No sources" });
  });

  it("fatal errors win even before load", () => {
    const s = apply(initHealth(T0, false), { kind: "error", message: "All servers failed", fatal: true }, T0 + 100);
    expect(checkHealth(s, T0 + 101, cfg)).toMatchObject({ reason: "provider_error" });
  });
});

describe("regression: a healthy player is never declared stalled, whatever its update rate", () => {
  /** Plays `seconds` of video, reporting the position every `intervalMs`, and returns the first failure (or null). */
  function playFor(seconds: number, intervalMs: number, position: (t: number) => number = (t) => t) {
    let s = apply(loaded(true), play(0), T0 + 2000);
    for (let ms = intervalMs; ms <= seconds * 1000; ms += intervalMs) {
      const now = T0 + 2000 + ms;
      s = apply(s, tick(position(ms / 1000)), now);
      const failure = checkHealth(s, now, cfg);
      if (failure) return { failure, atSeconds: ms / 1000 };
    }
    return null;
  }

  it.each([20, 50, 100, 150, 250, 500, 1000])("position reported every %i ms", (intervalMs) => {
    expect(playFor(120, intervalMs)).toBeNull();
  });

  it("position reported as whole seconds, several times per second", () => {
    expect(playFor(120, 250, (t) => Math.floor(t))).toBeNull();
  });

  it("jittery update timing", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    let s = apply(loaded(true), play(0), T0 + 2000);
    let video = 0;
    let now = T0 + 2000;
    for (let i = 0; i < 2000; i++) {
      const dt = 15 + rand() * 235; // 15-250 ms between updates
      now += dt;
      video += dt / 1000;
      s = apply(s, tick(video), now);
      expect(checkHealth(s, now, cfg)).toBeNull();
    }
  });

  it("still detects a genuinely frozen position when updates arrive rapidly", () => {
    const result = playFor(60, 100, () => 42);
    expect(result?.failure.reason).toBe("stalled");
    expect(result!.atSeconds).toBeGreaterThan(cfg.stallTimeoutMs / 1000);
    expect(result!.atSeconds).toBeLessThan(cfg.stallTimeoutMs / 1000 + 1);
  });

  it("detects a position that creeps slower than real time (barely moving)", () => {
    // 0.01 s of video per 1 s of wall clock for two minutes: effectively frozen.
    expect(playFor(120, 1000, (t) => t * 0.01)?.failure.reason).toBe("stalled");
  });
});
