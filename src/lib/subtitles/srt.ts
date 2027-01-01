import type { SubtitleSegment } from "./types";

/** Bump when anything in this file changes the parsed output. */
export const PARSER_VERSION = "srt-1";

const TIME = String.raw`(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})`;
const TIMING = new RegExp(String.raw`^\s*${TIME}\s*-->\s*${TIME}`);

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rlm: "", lrm: "" };

function toSeconds(h: string | undefined, m: string, s: string, ms: string): number {
  return Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, "0")) / 1000;
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Removes markup and decoration but keeps the words (and sound cues such as [door slams]). */
export function cleanCueText(raw: string): string {
  const stripped = raw
    .replace(/\{\\[^}]*\}/g, "") // ASS/SSA overrides such as {\an8}
    .replace(/<[^>]*>/g, ""); // <i>, <b>, <font ...>
  // Decode entities before touching '#', which is part of numeric entities such as &#233;.
  return decodeEntities(stripped)
    .replace(/[♪♫♬]+/g, " ")
    .replace(/(^|\n)\s*#+\s|\s#+\s*(?=\n|$)/g, " ") // '#' used as a music marker at line edges
    .replace(/\s*\n\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Parses SRT (and the common WebVTT subset). Tolerant of missing blank lines, BOMs, CRLF and bad timings. */
export function parseSrt(input: string): SubtitleSegment[] {
  const lines = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  const cues: SubtitleSegment[] = [];

  for (let i = 0; i < lines.length; i++) {
    const m = TIMING.exec(lines[i]);
    if (!m) continue;
    const start = toSeconds(m[1], m[2], m[3], m[4]);
    let end = toSeconds(m[5], m[6], m[7], m[8]);

    const textLines: string[] = [];
    let j = i + 1;
    while (j < lines.length) {
      const line = lines[j];
      if (line.trim() === "") break;
      if (TIMING.test(line)) break; // next cue with no blank line between
      if (/^\d+$/.test(line.trim()) && j + 1 < lines.length && TIMING.test(lines[j + 1])) break; // next cue's index
      textLines.push(line);
      j++;
    }
    i = j - 1;

    const text = cleanCueText(textLines.join("\n"));
    if (!text || !Number.isFinite(start)) continue;
    if (!(end > start)) end = start + 2; // malformed duration
    cues.push({ start, end, text });
  }

  cues.sort((a, b) => a.start - b.start);
  return mergeDuplicates(cues);
}

/** Some files repeat the same line back to back with overlapping times. */
function mergeDuplicates(cues: SubtitleSegment[]): SubtitleSegment[] {
  const out: SubtitleSegment[] = [];
  for (const cue of cues) {
    const prev = out[out.length - 1];
    if (prev && prev.text === cue.text && cue.start <= prev.end + 0.5) prev.end = Math.max(prev.end, cue.end);
    else out.push({ ...cue });
  }
  return out;
}

const WATERMARK =
  /opensubtitles|osdb|subtitles?\s+(by|from)|support us|become a (vip|member)|advertis|www\.[a-z0-9-]+\.(com|org|net)|downloaded from|sync(?:ed)?\s*(?:and|&)\s*correct|addic7ed|yts|yify|podnapisi|subscene|ripped by|captioned by|translated by|resync/i;

/** Drops uploader credits and ads, which sit in the first and last few cues of a file. */
export function stripWatermarks(cues: SubtitleSegment[], edge = 6): SubtitleSegment[] {
  return cues.filter((cue, index) => {
    const nearEdge = index < edge || index >= cues.length - edge;
    return !(nearEdge && WATERMARK.test(cue.text));
  });
}

/** Decodes a downloaded subtitle file: UTF-8 when valid, otherwise Windows-1252 (common for older files). */
export function decodeSubtitleBytes(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
