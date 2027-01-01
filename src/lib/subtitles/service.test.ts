import { describe, expect, it } from "vitest";
import { MemorySubtitleStore } from "@/lib/cache/memory";
import { SubtitleError } from "./errors";
import { getSubtitleTrack } from "./service";
import type { SubtitleProvider, SubtitleRequest, SubtitleTrack } from "./types";

const req: SubtitleRequest = { mediaType: "movie", tmdbId: 1, season: null, episode: null, language: "en" };
const track = (provider: string): SubtitleTrack => ({
  provider, providerTrackId: "t", language: "en", releaseName: null, lastCueEnd: 10, parserVersion: "p",
  segments: [{ start: 0, end: 1, text: "hi" }], sourceKey: `${provider}:t:p`,
});

function provider(id: string, behaviour: () => Promise<SubtitleTrack | null>) {
  const p = { id, calls: 0, async find() { p.calls++; return behaviour(); } };
  return p as SubtitleProvider & { calls: number };
}

describe("getSubtitleTrack", () => {
  it("fetches once, then serves from the store", async () => {
    const store = new MemorySubtitleStore();
    const p = provider("a", async () => track("a"));
    expect((await getSubtitleTrack(req, { providers: [p], store }))?.provider).toBe("a");
    expect((await getSubtitleTrack(req, { providers: [p], store }))?.provider).toBe("a");
    expect(p.calls).toBe(1);
  });

  it("remembers 'not found' for a day, then looks again", async () => {
    let now = 1_000_000;
    const store = new MemorySubtitleStore(() => now);
    const p = provider("a", async () => null);
    const deps = { providers: [p], store, now: () => now };
    expect(await getSubtitleTrack(req, deps)).toBeNull();
    expect(await getSubtitleTrack(req, deps)).toBeNull();
    expect(p.calls).toBe(1);
    now += 24 * 3600 * 1000 + 1;
    await getSubtitleTrack(req, deps);
    expect(p.calls).toBe(2);
  });

  it("falls through to the next provider", async () => {
    const a = provider("a", async () => null);
    const b = provider("b", async () => track("b"));
    expect((await getSubtitleTrack(req, { providers: [a, b], store: new MemorySubtitleStore() }))?.provider).toBe("b");
  });

  it("uses the next provider when the first fails operationally", async () => {
    const a = provider("a", async () => { throw new SubtitleError("quota_exhausted", "q"); });
    const b = provider("b", async () => track("b"));
    expect((await getSubtitleTrack(req, { providers: [a, b], store: new MemorySubtitleStore() }))?.provider).toBe("b");
  });

  it("never claims 'no subtitles' when a provider failed and the others found nothing", async () => {
    const store = new MemorySubtitleStore();
    const a = provider("a", async () => { throw new SubtitleError("unavailable", "down"); });
    const b = provider("b", async () => null);
    await expect(getSubtitleTrack(req, { providers: [a, b], store })).rejects.toMatchObject({ code: "unavailable" });
    // and the failure is not cached as a miss: the failing provider is asked again
    await expect(getSubtitleTrack(req, { providers: [a, b], store })).rejects.toBeDefined();
    expect(a.calls).toBe(2);
  });

  it("keys the cache by episode, language and provider", async () => {
    const store = new MemorySubtitleStore();
    const p = provider("a", async () => track("a"));
    const ep = (n: number): SubtitleRequest => ({ mediaType: "tv", tmdbId: 9, season: 1, episode: n, language: "en" });
    await getSubtitleTrack(ep(1), { providers: [p], store });
    await getSubtitleTrack(ep(2), { providers: [p], store });
    await getSubtitleTrack({ ...ep(1), language: "es" }, { providers: [p], store });
    expect(p.calls).toBe(3);
  });

  it("shares one lookup between concurrent identical requests", async () => {
    const p = provider("a", async () => { await new Promise((r) => setTimeout(r, 20)); return track("a"); });
    const store = new MemorySubtitleStore();
    await Promise.all([getSubtitleTrack(req, { providers: [p], store }), getSubtitleTrack(req, { providers: [p], store })]);
    expect(p.calls).toBe(1);
  });

  it("is not derailed by a broken cache", async () => {
    const broken = { get: async () => { throw new Error("db down"); }, putFound: async () => { throw new Error("db down"); }, putMissing: async () => { throw new Error("db down"); } };
    const p = provider("a", async () => track("a"));
    expect((await getSubtitleTrack(req, { providers: [p], store: broken }))?.provider).toBe("a");
  });

  it("does not hide programming errors", async () => {
    const p = provider("a", async () => { throw new TypeError("bug"); });
    await expect(getSubtitleTrack(req, { providers: [p], store: new MemorySubtitleStore() })).rejects.toBeInstanceOf(TypeError);
  });
});
