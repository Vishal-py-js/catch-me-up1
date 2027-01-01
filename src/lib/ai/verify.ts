/**
 * Heuristic leak detector. A recap may only contain names that appear in the dialogue. A proper noun in the
 * output that is absent from the transcript is a sign the model drew on prior knowledge of the film, which is
 * how a spoiler could slip in. This cannot catch everything, so it is a second layer after the prompt rules and
 * the structural guarantee that the model only ever receives dialogue up to the cutoff.
 */

const ALLOWED = new Set(
  [
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
    "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
    "christmas", "easter", "halloween", "god", "english", "american", "british", "french", "german", "spanish", "chinese", "japanese", "russian",
    "mr", "mrs", "ms", "dr", "miss", "sir", "madam",
  ],
);

const tokens = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

export function unsupportedNames(summary: string, transcript: string): string[] {
  const known = new Set(tokens(transcript));
  const found = new Set<string>();

  const consider = (word: string) => {
    const parts = tokens(word.replace(/['’]s$/i, ""));
    if (parts.length === 0) return;
    if (parts.every((p) => p.length < 3 || known.has(p) || ALLOWED.has(p))) return;
    found.add(word);
  };

  // Names in bold (the characters mode puts names there) are checked wherever they sit in a sentence.
  for (const m of summary.matchAll(/\*\*([^*]+)\*\*/g)) {
    for (const w of m[1].match(/[A-Za-z][A-Za-z'’-]*/g) ?? []) if (/^[A-Z]/.test(w)) consider(w);
  }
  // Elsewhere only mid-sentence capitals count; sentence-initial words are capitalised for grammar.
  const plain = summary.replace(/\*\*/g, "");
  for (const sentence of plain.split(/(?<=[.!?:])\s+|\n+/)) {
    const words = sentence.replace(/^[-*•\d.\s]+/, "").match(/[A-Za-z][A-Za-z'’-]*/g) ?? [];
    for (const w of words.slice(1)) if (/^[A-Z][a-z]/.test(w)) consider(w);
  }
  return [...found];
}

/** Distinct unsupported names at or above this count trigger one stricter retry. */
export const UNSUPPORTED_NAME_THRESHOLD = 3;
