import { describe, expect, it } from "vitest";
import { DEFAULT_SPOILER_POLICY, assessTrackFit, safetyMargin, segmentsInWindow, segmentsUpTo, spoilerSafeCutoff } from "./extract";
import { formatTranscript } from "./format";
import { cleanCueText, decodeSubtitleBytes, parseSrt, stripWatermarks } from "./srt";
import type { SubtitleSegment } from "./types";

const seg = (start: number, text = `line ${start}`, end = start + 2): SubtitleSegment => ({ start, end, text });

describe("parseSrt", () => {
  it("parses standard SRT with CRLF, BOM and multi-line cues", () => {
    const srt = "\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\nHello there.\r\nHow are you?\r\n\r\n2\r\n01:02:03,004 --> 01:02:05,000\r\nSecond.\r\n";
    expect(parseSrt(srt)).toEqual([
      { start: 1, end: 3.5, text: "Hello there. How are you?" },
      { start: 3723.004, end: 3725, text: "Second." },
    ]);
  });

  it("copes with missing blank lines between cues and with dots as the decimal separator", () => {
    const srt = "1\n00:00:01.000 --> 00:00:02.000\nOne\n2\n00:00:03.000 --> 00:00:04.000\nTwo\n00:00:05,000 --> 00:00:06,000\nThree";
    expect(parseSrt(srt).map((c) => c.text)).toEqual(["One", "Two", "Three"]);
  });

  it("strips tags, ASS overrides, entities and music markers", () => {
    expect(cleanCueText("<i>Hello</i> {\\an8}&amp; <font color=\"red\">welcome</font>")).toBe("Hello & welcome");
    expect(cleanCueText("♪ la la ♪")).toBe("la la");
    expect(cleanCueText("# la la #")).toBe("la la");
    expect(cleanCueText("Room #5 and C#")).toBe("Room #5 and C#"); // '#' inside text is kept
    expect(cleanCueText("Caf&eacute; &#233; &#xE9; &bogus;")).toBe("Caf&eacute; é é &bogus;");
  });

  it("keeps sound cues, skips empty cues, repairs bad durations and sorts by time", () => {
    const out = parseSrt("1\n00:00:10,000 --> 00:00:09,000\n[door slams]\n\n2\n00:00:05,000 --> 00:00:06,000\n<i></i>\n\n3\n00:00:02,000 --> 00:00:03,000\nFirst");
    expect(out).toEqual([
      { start: 2, end: 3, text: "First" },
      { start: 10, end: 12, text: "[door slams]" },
    ]);
  });

  it("merges back-to-back duplicate lines", () => {
    const out = parseSrt("1\n00:00:01,000 --> 00:00:02,000\nSame\n\n2\n00:00:02,200 --> 00:00:03,000\nSame\n\n3\n00:00:04,000 --> 00:00:05,000\nDifferent");
    expect(out).toEqual([
      { start: 1, end: 3, text: "Same" },
      { start: 4, end: 5, text: "Different" },
    ]);
  });

  it("parses WebVTT-style short timestamps and ignores garbage", () => {
    expect(parseSrt("WEBVTT\n\n00:01.500 --> 00:02.000\nShort form").map((c) => c.start)).toEqual([1.5]);
    expect(parseSrt("not a subtitle file at all")).toEqual([]);
    expect(parseSrt("")).toEqual([]);
  });

  it("handles milliseconds with fewer than three digits", () => {
    expect(parseSrt("1\n00:00:01,5 --> 00:00:02,25\nx")[0]).toMatchObject({ start: 1.5, end: 2.25 });
  });
});

describe("stripWatermarks / decoding", () => {
  it("removes uploader ads near the edges only", () => {
    const body = Array.from({ length: 30 }, (_, i) => seg(10 + i * 5, i === 15 ? "Visit www.example.com for more" : `dialogue ${i}`));
    const withAds = [seg(1, "Support us and become VIP member"), ...body, seg(300, "Subtitles by SomeTeam")];
    const out = stripWatermarks(withAds);
    expect(out.some((c) => /VIP|SomeTeam/.test(c.text))).toBe(false);
    expect(out.some((c) => c.text.includes("www.example.com"))).toBe(true); // mid-file dialogue untouched
  });

  it("decodes UTF-8, falling back to Windows-1252", () => {
    expect(decodeSubtitleBytes(new TextEncoder().encode("café").buffer as ArrayBuffer)).toBe("café");
    expect(decodeSubtitleBytes(new Uint8Array([0x63, 0x61, 0x66, 0xe9]).buffer)).toBe("café");
  });
});

describe("spoiler cutoff", () => {
  it("never exceeds the viewer's position and always floors to a bucket", () => {
    for (const p of [0, 1, 14, 15, 59, 61, 120, 600, 1799.9, 3600, 7200, 20_000]) {
      const c = spoilerSafeCutoff(p);
      expect(c).toBeLessThanOrEqual(p);
      expect(c % DEFAULT_SPOILER_POLICY.bucketSeconds).toBe(0);
      expect(c).toBeGreaterThanOrEqual(0);
    }
  });

  it("pulls back by a margin that grows with position, capped", () => {
    expect(safetyMargin(0)).toBe(15);
    expect(safetyMargin(1000)).toBe(25);
    expect(safetyMargin(100_000)).toBe(120);
    expect(spoilerSafeCutoff(1800)).toBe(1740); // 1800 - 33 = 1767 -> 1740
  });

  it("is monotonic: later positions never reduce coverage", () => {
    let prev = 0;
    for (let p = 0; p < 8000; p += 7) {
      const c = spoilerSafeCutoff(p);
      expect(c).toBeGreaterThanOrEqual(prev);
      prev = c;
    }
  });

  it("treats non-finite or negative positions as the start", () => {
    for (const p of [Number.NaN, -5, Number.NEGATIVE_INFINITY]) expect(spoilerSafeCutoff(p)).toBe(0);
  });

  it("selects only cues starting at or before the cutoff", () => {
    const cues = [seg(0), seg(59), seg(60), seg(61), seg(500)];
    expect(segmentsUpTo(cues, 60).map((c) => c.start)).toEqual([0, 59, 60]);
    expect(segmentsUpTo(cues, -1)).toEqual([]);
  });

  it("windows to the last N seconds before the cutoff", () => {
    const cues = [seg(0), seg(100), seg(299), seg(300), seg(301), seg(600), seg(601)];
    expect(segmentsInWindow(cues, 600, 300).map((c) => c.start)).toEqual([301, 600]);
  });
});

describe("assessTrackFit", () => {
  it("accepts a plausible length and rejects different cuts", () => {
    expect(assessTrackFit(6900, 7200)).toMatchObject({ ok: true });
    expect(assessTrackFit(7500, 7200)).toMatchObject({ ok: false, reason: "subtitles_too_long" });
    expect(assessTrackFit(7400, 7200)).toMatchObject({ ok: true }); // within measurement slack
    expect(assessTrackFit(3000, 7200)).toMatchObject({ ok: false, reason: "subtitles_too_short" });
  });
  it("cannot judge without a duration, and does not block", () => {
    for (const d of [null, undefined, 0, Number.NaN]) expect(assessTrackFit(5000, d)).toEqual({ ok: true, ratio: null });
  });
});

describe("formatTranscript", () => {
  it("groups cues into timestamped lines and counts words", () => {
    const t = formatTranscript([seg(0, "Hello"), seg(5, "World"), seg(30, "Later")]);
    expect(t.text).toBe("[0:00] Hello / World\n[0:30] Later");
    expect(t.wordCount).toBe(3);
    expect(t.truncated).toBe(false);
  });
  it("drops consecutive duplicate lines and formats hours", () => {
    expect(formatTranscript([seg(3700, "Hi"), seg(3701, "Hi")]).text).toBe("[1:01:40] Hi");
  });
  it("truncates the middle of very long transcripts, keeping the start and the most recent dialogue", () => {
    const cues = Array.from({ length: 4000 }, (_, i) => seg(i * 25, `dialogue number ${i} with padding words here`));
    const t = formatTranscript(cues, 20_000);
    expect(t.truncated).toBe(true);
    expect(t.text).toContain("dialogue number 0 ");
    expect(t.text).toContain("dialogue number 3999 ");
    expect(t.text).toContain("[earlier dialogue omitted for length]");
    expect(t.text.length).toBeLessThan(24_000);
  });
});
