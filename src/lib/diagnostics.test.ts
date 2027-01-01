import { beforeEach, describe, expect, it } from "vitest";
import { buildDiagnosticReport } from "./diagnostics";
import { describeOutcome, getMessageLog, recordRawMessage, resetMessageLog, type RawPlayerMessage } from "./streaming/diagnostics";

const ok = (event: "timeupdate" | "play", t = 1): RawPlayerMessage["result"] => ({ ok: true, message: { kind: "player", event, currentTime: t, duration: 100 } });
const msg = (over: Partial<RawPlayerMessage> = {}): RawPlayerMessage => ({
  providerId: "vidy", origin: "https://vidy.st", fromOurFrame: true, data: "{}", result: ok("timeupdate"), receivedAt: 1_000, ...over,
});

beforeEach(() => resetMessageLog());

describe("message log", () => {
  it("counts accepted and rejected messages by kind", () => {
    recordRawMessage(msg());
    recordRawMessage(msg());
    recordRawMessage(msg({ result: ok("play") }));
    recordRawMessage(msg({ result: { ok: true, message: { kind: "alive", detail: "MEDIA_DATA" } } }));
    recordRawMessage(msg({ result: { ok: false, reason: "unrecognized_message" }, data: '{"type":"WHAT"}' }));
    const log = getMessageLog();
    expect(log.total).toBe(5);
    expect(log.accepted).toEqual({ timeupdate: 2, play: 1, MEDIA_DATA: 1 });
    expect(log.rejected).toEqual({ unrecognized_message: 1 });
  });

  it("keeps a few examples of every outcome, so a rare odd message is not buried by thousands of timeupdates", () => {
    recordRawMessage(msg({ result: { ok: false, reason: "unrecognized_message" }, data: '{"type":"ODD"}' }));
    for (let i = 0; i < 5000; i++) recordRawMessage(msg({ receivedAt: 2_000 + i }));
    const log = getMessageLog();
    expect(log.recent).toHaveLength(25);
    expect(log.recent.some((m) => m.preview.includes("ODD"))).toBe(false); // gone from the recent window...
    expect(log.samples.some((m) => m.preview.includes("ODD"))).toBe(true); // ...but kept as a sample
    expect(log.samples.filter((m) => m.outcome.startsWith("ok timeupdate"))).toHaveLength(3);
  });

  it("truncates long payloads and handles values that cannot be serialized", () => {
    recordRawMessage(msg({ data: "x".repeat(5000) }));
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    recordRawMessage(msg({ data: circular }));
    recordRawMessage(msg({ data: undefined }));
    const { recent } = getMessageLog();
    expect(recent[0].preview).toHaveLength(200 + "… (5000 chars)".length);
    expect(recent).toHaveLength(3);
  });

  it("records where each message came from", () => {
    recordRawMessage(msg({ fromOurFrame: false, origin: "https://www.vidy.st" }));
    expect(getMessageLog().recent[0]).toMatchObject({ fromOurFrame: false, origin: "https://www.vidy.st", providerId: "vidy" });
  });

  it("describes outcomes in words", () => {
    expect(describeOutcome(ok("timeupdate", 12.34)).text).toBe("ok timeupdate t=12.3s dur=100");
    expect(describeOutcome({ ok: false, reason: "invalid_payload", detail: "currentTime" }).text).toBe("rejected: invalid_payload (currentTime)");
  });
});

describe("buildDiagnosticReport", () => {
  it("summarises player state, messages, the last request and the server's readiness, in plain JSON", () => {
    recordRawMessage(msg({ receivedAt: 9_000 }));
    const text = buildDiagnosticReport({
      now: 10_000,
      page: "/watch/7?type=movie",
      player: { status: "playing", currentTime: 123.456, duration: 7200, lastEventAt: 9_500 },
      messages: getMessageLog(),
      catchUp: { httpStatus: 503, error: "subtitles_unavailable", message: "Subtitles can't be fetched", hint: "OPENSUBTITLES_API_KEY is not set." },
      server: { subtitles: { apiKeySet: false } },
    });
    const r = JSON.parse(text);
    expect(r.page).toBe("/watch/7?type=movie");
    expect(r.player).toEqual({ status: "playing", positionSeconds: 123.5, durationSeconds: 7200, lastEventSecondsAgo: 0.5 });
    expect(r.playerMessages.total).toBe(1);
    expect(r.playerMessages.accepted).toEqual({ timeupdate: 1 });
    expect(r.playerMessages.samples[0]).toMatchObject({ outcome: "ok timeupdate t=1.0s dur=100", origin: "https://vidy.st", secondsAgo: 1 });
    expect(r.catchUpRequest).toMatchObject({ httpStatus: 503, hint: "OPENSUBTITLES_API_KEY is not set." });
    expect(r.server).toEqual({ subtitles: { apiKeySet: false } });
    expect(r.generatedAt).toBe("1970-01-01T00:00:10.000Z");
  });

  it("says plainly when the player has never reported anything", () => {
    const r = JSON.parse(
      buildDiagnosticReport({ now: 5_000, page: "/", player: { status: "idle", currentTime: 0, duration: null, lastEventAt: null }, messages: getMessageLog(), catchUp: null, server: null }),
    );
    expect(r.player.lastEventSecondsAgo).toBeNull();
    expect(r.playerMessages.total).toBe(0);
  });
});
