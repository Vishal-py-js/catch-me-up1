// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { vidyProvider, type FailoverConfig, type StreamingProvider } from "@/lib/streaming";
import { VideoPlayer } from "./VideoPlayer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CONFIG: FailoverConfig = {
  loadTimeoutMs: 5_000,
  silenceTimeoutMs: 4_000,
  stallTimeoutMs: 6_000,
  bufferingTimeoutMs: 5_000,
};

/** Minimal provider speaking JSON {event,currentTime,duration}, with its own origin. */
function stub(id: string, origin: string, resume: "url" | "command" = "url"): StreamingProvider & { seeks: number[] } {
  const seeks: number[] = [];
  return {
    id,
    label: id === "alpha" ? "Alpha" : "Beta",
    allowedOrigins: () => [origin],
    iframeAllow: "autoplay",
    supports: () => true,
    resume,
    seeks,
    buildUrl: (_t, { startAt }) => `${origin}/embed?start=${startAt}`,
    createParser: () => ({
      parse(data, from) {
        if (from !== origin) return { ok: false, reason: "origin_not_allowed" };
        const d = JSON.parse(String(data));
        if (d.event === "duration") return { ok: true, message: { kind: "duration", seconds: d.value } };
        return { ok: true, message: { kind: "player", event: d.event, currentTime: d.currentTime ?? 0, duration: 100 } };
      },
    }),
    sendSeek: (_w, _o, s) => void seeks.push(s),
  };
}

const A = "https://alpha.test";
const B = "https://beta.test";
const target = { type: "movie", tmdbId: 1 } as const;

function frame() {
  return document.querySelector("iframe") as HTMLIFrameElement;
}
function post(origin: string, data: object, from: "frame" | "other" = "frame") {
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", { data: JSON.stringify(data), origin, source: from === "frame" ? frame().contentWindow : window }),
    );
  });
}
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

function setup(providers: StreamingProvider[], extra: Partial<React.ComponentProps<typeof VideoPlayer>> = {}) {
  return render(<VideoPlayer target={target} title="t" providers={providers} failover={CONFIG} autoSwitch {...extra} />);
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(navigator, "userActivation", { value: { hasBeenActive: true }, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("automatic switching is off unless asked for", () => {
  it("never moves to another provider by itself, however broken the first one looks", () => {
    const failures: string[] = [];
    const changes: unknown[] = [];
    render(
      <VideoPlayer target={target} title="t" providers={[stub("alpha", A), stub("beta", B)]} failover={CONFIG} onFailure={(f) => failures.push(f.reason)} onProviderChange={(c) => changes.push(c)} />,
    );
    const iframe = frame();
    advance(CONFIG.loadTimeoutMs + 1500);
    advance(10 * 60_000);
    expect(frame()).toBe(iframe);
    expect(frame().src).toContain(A);
    expect(changes).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(failures).toEqual(["load_timeout"]); // still recorded for diagnostics
  });

  it("does not switch a player that stalls mid-movie either", () => {
    render(<VideoPlayer target={target} title="t" providers={[stub("alpha", A), stub("beta", B)]} failover={CONFIG} />);
    fireEvent.load(frame());
    post(A, { event: "play", currentTime: 0 });
    for (let t = 1; t <= 30; t++) {
      advance(1000);
      post(A, { event: "timeupdate", currentTime: t });
    }
    advance(CONFIG.stallTimeoutMs * 5);
    expect(frame().src).toContain(A);
  });
});

describe("VideoPlayer failover (opt-in)", () => {
  it("starts on the first provider and shows nothing alarming while healthy", () => {
    setup([stub("alpha", A), stub("beta", B)]);
    expect(frame().src).toContain(A);
    fireEvent.load(frame());
    post(A, { event: "play", currentTime: 0 });
    for (let t = 1; t <= 30; t++) {
      advance(1000);
      post(A, { event: "timeupdate", currentTime: t });
    }
    expect(frame().src).toContain(A);
    expect(screen.getByRole("status").textContent).toContain("Source: Alpha");
  });

  it("switches when the first provider never loads", () => {
    const changes: unknown[] = [];
    setup([stub("alpha", A), stub("beta", B)], { onProviderChange: (c) => changes.push(c) });
    advance(CONFIG.loadTimeoutMs + 1500);
    expect(frame().src).toContain(B);
    expect(screen.getByRole("status").textContent).toMatch(/Alpha didn't load in time\. Switched to Beta/);
    expect(changes).toEqual([{ from: "alpha", to: "beta", reason: "load_timeout", detail: expect.stringContaining("loaded=never") }]);
  });

  it("switches when the page loads but stays silent", () => {
    setup([stub("alpha", A), stub("beta", B)]);
    advance(500);
    fireEvent.load(frame());
    advance(CONFIG.silenceTimeoutMs + 1500);
    expect(frame().src).toContain(B);
  });

  it("does not treat silence as failure when no autoplay is expected", () => {
    Object.defineProperty(navigator, "userActivation", { value: { hasBeenActive: false }, configurable: true });
    setup([stub("alpha", A), stub("beta", B)]);
    fireEvent.load(frame());
    advance(120_000);
    expect(frame().src).toContain(A);
  });

  it("resumes the second provider near where the first stalled", () => {
    setup([stub("alpha", A), stub("beta", B)]);
    fireEvent.load(frame());
    post(A, { event: "play", currentTime: 0 });
    for (let t = 1; t <= 100; t++) {
      advance(1000);
      post(A, { event: "timeupdate", currentTime: 600 + t });
    }
    // playback freezes at 700s
    advance(CONFIG.stallTimeoutMs + 1500);
    expect(frame().src).toBe(`${B}/embed?start=697`); // 700s minus the 3s rewind
    expect(screen.getByRole("status").textContent).toContain("stopped playing");
  });

  it("ignores messages from a different origin: they never keep a dead player alive or move the position", () => {
    const events: string[] = [];
    setup([stub("alpha", A), stub("beta", B)], { onPlayerEvent: (e) => events.push(e.event) });
    fireEvent.load(frame());
    for (let i = 0; i < 8; i++) {
      advance(1000);
      post("https://evil.test", { event: "play", currentTime: 1 });
    }
    expect(events).toEqual([]);
    expect(frame().src).toContain(B);
  });

  it("accepts messages from the provider's origin even when a frame nested inside the player posted them", () => {
    const events: string[] = [];
    setup([stub("alpha", A), stub("beta", B)], { onPlayerEvent: (e) => events.push(`${e.event}@${e.currentTime}`) });
    fireEvent.load(frame());
    post(A, { event: "play", currentTime: 4 }, "other"); // source is not the iframe's own window
    for (let t = 5; t <= 40; t++) {
      advance(1000);
      post(A, { event: "timeupdate", currentTime: t }, "other");
    }
    expect(frame().src).toContain(A); // healthy, not switched
    expect(events[0]).toBe("play@4");
    expect(events.length).toBe(37);
  });

  it("when every provider fails the player stays mounted and offers a retry for each", () => {
    const failures: string[] = [];
    setup([stub("alpha", A), stub("beta", B)], { onFailure: (f) => failures.push(`${f.provider}:${f.reason}`) });
    advance(CONFIG.loadTimeoutMs + 1500); // alpha fails -> beta
    advance(CONFIG.loadTimeoutMs + 1500); // beta fails -> nothing left
    expect(screen.getByRole("alert").textContent).toContain("couldn't start playback from any source");
    expect(frame().src).toContain(B); // not torn down: a wrong call must never destroy a working player
    expect(failures).toEqual(["alpha:load_timeout", "beta:load_timeout"]);
    fireEvent.click(screen.getByRole("button", { name: /Try Alpha/ }));
    expect(frame().src).toContain(A);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lets the viewer switch manually, and cycles back", () => {
    setup([stub("alpha", A), stub("beta", B)]);
    fireEvent.click(screen.getByRole("button", { name: /Switch source/ }));
    expect(frame().src).toContain(B);
    fireEvent.click(screen.getByRole("button", { name: /Switch source/ }));
    expect(frame().src).toContain(A);
  });

  it("fails over immediately on a fatal provider error", () => {
    const first = stub("alpha", A);
    first.createParser = () => ({ parse: () => ({ ok: true, message: { kind: "error", message: "No sources", fatal: true } }) });
    setup([first, stub("beta", B)]);
    fireEvent.load(frame());
    post(A, { event: "x" });
    advance(1500);
    expect(frame().src).toContain(B);
  });

  it("forwards neutral events from whichever provider is active", () => {
    const events: string[] = [];
    setup([stub("alpha", A), stub("beta", B)], { onPlayerEvent: (e) => events.push(`${e.event}@${e.currentTime}`) });
    advance(CONFIG.loadTimeoutMs + 1500);
    fireEvent.load(frame());
    post(B, { event: "play", currentTime: 5 });
    expect(events).toEqual(["play@5"]);
  });

  it("sends a seek command (to the sender's origin) for command-resume providers", () => {
    const beta = stub("beta", B, "command");
    setup([beta], { startAt: 125 });
    fireEvent.load(frame());
    post(B, { event: "duration", value: 7200 });
    expect(beta.seeks).toEqual([125]);
    post(B, { event: "timeupdate", currentTime: 0 }); // seek did not take: retry
    expect(beta.seeks).toEqual([125, 125]);
    post(B, { event: "timeupdate", currentTime: 125 }); // took effect: stop
    post(B, { event: "timeupdate", currentTime: 126 });
    expect(beta.seeks).toEqual([125, 125]);
  });

  it("with a single provider nothing is ever shown or touched, however slow it is (failures are only recorded)", () => {
    const failures: string[] = [];
    const changes: unknown[] = [];
    setup([stub("alpha", A)], { startAt: 50, onFailure: (f) => failures.push(f.reason), onProviderChange: (c) => changes.push(c) });
    const iframe = frame();
    expect(screen.queryByRole("button", { name: /Switch source/ })).toBeNull();

    advance(CONFIG.loadTimeoutMs + 1500); // the page is very slow to load
    advance(10 * 60_000);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(frame()).toBe(iframe); // same element: never remounted
    expect(frame().src).toContain(A);
    expect(failures).toEqual(["load_timeout"]); // recorded once for diagnostics, not repeated
    expect(changes).toEqual([]);
  });

  it("when the video finally loads, it just plays (no banner was shown, so nothing to dismiss)", () => {
    const events: string[] = [];
    setup([stub("alpha", A)], { onPlayerEvent: (e) => events.push(e.event) });
    advance(45_000); // far past every timeout
    fireEvent.load(frame());
    post(A, { event: "play", currentTime: 0 });
    for (let t = 1; t <= 20; t++) {
      advance(1000);
      post(A, { event: "timeupdate", currentTime: t });
    }
    expect(screen.queryByRole("alert")).toBeNull();
    expect(events[0]).toBe("play");
    expect(events.filter((e) => e === "timeupdate")).toHaveLength(20);
  });

  it("retrying after every provider failed resumes near where playback was", () => {
    setup([stub("alpha", A), stub("beta", B)]);
    fireEvent.load(frame());
    post(A, { event: "play", currentTime: 0 });
    for (let t = 1; t <= 90; t++) {
      advance(1000);
      post(A, { event: "timeupdate", currentTime: 300 + t });
    }
    advance(CONFIG.stallTimeoutMs + 1500); // alpha freezes at 390 -> beta
    fireEvent.load(frame());
    post(B, { event: "play", currentTime: 387 });
    for (let i = 0; i < CONFIG.stallTimeoutMs + 2; i++) {
      advance(1000);
      post(B, { event: "timeupdate", currentTime: 388 }); // beta freezes too
    }
    expect(screen.getByRole("alert").textContent).toContain("couldn't start playback from any source");
    fireEvent.click(screen.getByRole("button", { name: /Try Alpha/ }));
    expect(frame().src).toBe(`${A}/embed?start=385`);
  });

  it("reports why: the failure detail includes what the player had said", () => {
    const details: (string | undefined)[] = [];
    setup([stub("alpha", A)], { onFailure: (f) => details.push(f.detail) });
    fireEvent.load(frame());
    post(A, { event: "play", currentTime: 0 });
    advance(CONFIG.stallTimeoutMs + 1500);
    expect(details[0]).toMatch(/status=playing .*lastMessage=.*lastProgress=.*everPlayed=true/);
  });
});

describe("regression: a working Vidy player is left alone", () => {
  const VIDY = "https://vidy.st";
  const vidyMsg = (payload: object) => post(VIDY, payload);
  // Same wiring as production (real Vidy adapter and parser), shorter timeouts so the test runs quickly.
  const mount = (extra: Partial<React.ComponentProps<typeof VideoPlayer>> = {}) =>
    render(<VideoPlayer target={target} title="t" providers={[vidyProvider]} failover={CONFIG} {...extra} />);

  it.each([20, 100, 250, 1000])("plays for 90 s with the position reported every %i ms: no failure, no banner, same player", (intervalMs) => {
    const failures: string[] = [];
    const events: string[] = [];
    mount({ onFailure: (f) => failures.push(f.reason), onPlayerEvent: (e) => events.push(e.event) });
    const iframe = frame();
    expect(iframe.src).toContain("https://vidy.st/movie/1");
    fireEvent.load(iframe);

    vidyMsg({ event: "play", currentTime: 0, duration: 7200 });
    vidyMsg({ type: "MEDIA_DATA", data: "{}" });
    let video = 0;
    for (let ms = intervalMs; ms <= 90_000; ms += intervalMs) {
      advance(intervalMs);
      video += intervalMs / 1000;
      vidyMsg({ event: "timeupdate", currentTime: video, duration: 7200 });
      if (ms % 1000 === 0) vidyMsg({ type: "MEDIA_DATA", data: "{}" });
    }

    expect(failures).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(frame()).toBe(iframe); // the very same element: never remounted
    expect(events.filter((e) => e === "timeupdate").length).toBeGreaterThan(80);
  });

  it("replays a real Vidy session (two reports per tick, play and pause as timestamp messages) without a false alarm", () => {
    const failures: string[] = [];
    const events: string[] = [];
    mount({ onFailure: (f) => failures.push(f.reason), onPlayerEvent: (e) => events.push(e.event) });
    fireEvent.load(frame());
    const ev = (data: object) => vidyMsg({ type: "PLAYER_EVENT", data });

    ev({ event: "play", timestamp: 0.006564, duration: 9948.021, progress: 0, type: "movie", id: "693134", season: 1, episode: 1 });
    for (let i = 1; i <= 240; i++) {
      advance(250);
      const t = i * 0.25;
      ev({ event: "timeupdate", currentTime: t, duration: 9948, id: "693134", mediaType: "movie", season: 1, episode: 1 });
      ev({ event: "timeupdate", timestamp: t, duration: 9948.021, progress: t / 99.48, type: "movie", id: "693134", season: 1, episode: 1 });
      if (i % 4 === 0) vidyMsg({ type: "MEDIA_DATA", data: '{"tv-1396":{"poster":"x"}}' });
    }
    ev({ event: "pause", timestamp: 60, duration: 9948.021, type: "movie", id: "693134" });
    advance(10 * 60_000); // paused for ten minutes
    ev({ event: "play", timestamp: 60, duration: 9948.021, type: "movie", id: "693134" });
    ev({ event: "timeupdate", currentTime: 60.3, duration: 9948 });
    ev({ event: "timeupdate", currentTime: 61, duration: 9948 });

    expect(failures).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(events[0]).toBe("play");
    expect(events).toContain("pause");
    expect(events.filter((e) => e === "timeupdate")).toHaveLength(242); // the duplicates were collapsed
  });

  it("does not interfere while paused for a long time, or after the video ends", () => {
    const failures: string[] = [];
    mount({ onFailure: (f) => failures.push(f.reason) });
    fireEvent.load(frame());
    vidyMsg({ event: "play", currentTime: 0, duration: 100 });
    for (let t = 1; t <= 20; t++) {
      advance(1000);
      vidyMsg({ event: "timeupdate", currentTime: t, duration: 100 });
    }
    vidyMsg({ event: "pause", currentTime: 20, duration: 100 });
    advance(30 * 60_000);
    expect(failures).toEqual([]);
    vidyMsg({ event: "play", currentTime: 20, duration: 100 });
    vidyMsg({ event: "ended", currentTime: 100, duration: 100 });
    advance(30 * 60_000);
    expect(failures).toEqual([]);
  });

  it("records a Vidy player that really froze, but shows nothing and leaves it alone", () => {
    const failures: string[] = [];
    mount({ onFailure: (f) => failures.push(f.reason) });
    const iframe = frame();
    fireEvent.load(iframe);
    vidyMsg({ event: "play", currentTime: 0, duration: 7200 });
    for (let i = 1; i <= 10; i++) {
      advance(100);
      vidyMsg({ event: "timeupdate", currentTime: 61 + i * 0.1, duration: 7200 });
    }
    for (let i = 0; i < 200; i++) {
      advance(100);
      vidyMsg({ event: "timeupdate", currentTime: 62, duration: 7200 }); // stuck at 62 s
    }
    expect(failures).toEqual(["stalled"]);
    expect(frame()).toBe(iframe);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a video that is slow to start, or waiting for a click, gets no warning however long it takes", () => {
    // Exactly the reported case: the page is loaded, Vidy sends its heartbeat, but nothing is playing yet.
    const failures: string[] = [];
    mount({ onFailure: (f) => failures.push(f.reason) });
    const iframe = frame();
    fireEvent.load(iframe);
    for (let i = 0; i < 300; i++) {
      advance(1000);
      vidyMsg({ type: "MEDIA_DATA", data: '{"tv-1396":{"poster":"x"}}' });
    }
    expect(failures).toEqual([]); // not even recorded: a heartbeat without playback is not a fault
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(frame()).toBe(iframe);

    // and when the viewer eventually presses play it simply works
    vidyMsg({ type: "PLAYER_EVENT", data: { event: "play", timestamp: 12, duration: 7200 } });
    advance(1000);
    vidyMsg({ type: "PLAYER_EVENT", data: { event: "timeupdate", currentTime: 13, duration: 7200 } });
    expect(failures).toEqual([]);
  });

  it("a video that loads very late is left alone", () => {
    const iframe = (() => { mount(); return frame(); })();
    advance(120_000); // two minutes before the page finishes loading
    fireEvent.load(iframe);
    vidyMsg({ event: "play", currentTime: 0, duration: 7200 });
    for (let t = 1; t <= 30; t++) {
      advance(1000);
      vidyMsg({ event: "timeupdate", currentTime: t, duration: 7200 });
    }
    expect(screen.queryByRole("alert")).toBeNull();
    expect(frame()).toBe(iframe);
  });
});
