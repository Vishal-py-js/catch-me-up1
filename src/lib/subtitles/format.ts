import { formatTimestamp } from "@/lib/utils";
import type { SubtitleSegment } from "./types";

export interface Transcript {
  text: string;
  wordCount: number;
  truncated: boolean;
}

const GROUP_SECONDS = 20;
const OMITTED = "[earlier dialogue omitted for length]";

/**
 * Turns segments into a compact, chronological transcript: one line per ~20 seconds, prefixed with
 * the subtitle timestamp. Exactly the segments passed in are included, nothing else.
 */
export function formatTranscript(segments: readonly SubtitleSegment[], maxChars = 160_000): Transcript {
  const lines: string[] = [];
  let groupStart = Number.NEGATIVE_INFINITY;
  let parts: string[] = [];
  let label = "";
  let lastText = "";

  const flush = () => {
    if (parts.length) lines.push(`[${label}] ${parts.join(" / ")}`);
    parts = [];
  };

  for (const seg of segments) {
    if (seg.start - groupStart >= GROUP_SECONDS) {
      flush();
      groupStart = seg.start;
      label = formatTimestamp(seg.start);
    }
    if (seg.text !== lastText) parts.push(seg.text);
    lastText = seg.text;
  }
  flush();

  let truncated = false;
  let total = lines.reduce((n, l) => n + l.length + 1, 0);
  if (total > maxChars) {
    // Keep the opening (who is who) and the most recent dialogue; drop the middle.
    truncated = true;
    const head: string[] = [];
    const tail: string[] = [];
    let headChars = 0;
    let tailChars = 0;
    for (let i = 0; i < lines.length && headChars < maxChars * 0.2; i++) {
      head.push(lines[i]);
      headChars += lines[i].length + 1;
    }
    for (let i = lines.length - 1; i >= head.length && tailChars < maxChars * 0.8; i--) {
      tail.unshift(lines[i]);
      tailChars += lines[i].length + 1;
    }
    lines.splice(0, lines.length, ...head, OMITTED, ...tail);
    total = lines.reduce((n, l) => n + l.length + 1, 0);
  }

  const text = lines.join("\n");
  const wordCount = text.replace(/^\[[0-9:]+\] /gm, " ").replace(/ \/ /g, " ").split(/\s+/).filter(Boolean).length;
  return { text, wordCount, truncated };
}
