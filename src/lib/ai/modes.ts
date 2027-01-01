export const SUMMARY_MODES = ["quick", "detailed", "recent_5", "recent_10", "characters"] as const;
export type SummaryMode = (typeof SUMMARY_MODES)[number];

export interface ModeConfig {
  label: string;
  /** Only dialogue from the last N seconds before the cutoff, or null for everything so far. */
  windowSeconds: number | null;
  maxTokens: number;
}

export const MODE_CONFIG: Record<SummaryMode, ModeConfig> = {
  quick: { label: "Quick recap", windowSeconds: null, maxTokens: 500 },
  detailed: { label: "Detailed", windowSeconds: null, maxTokens: 1600 },
  recent_5: { label: "Last 5 min", windowSeconds: 5 * 60, maxTokens: 500 },
  recent_10: { label: "Last 10 min", windowSeconds: 10 * 60, maxTokens: 700 },
  characters: { label: "Characters", windowSeconds: null, maxTokens: 1400 },
};
