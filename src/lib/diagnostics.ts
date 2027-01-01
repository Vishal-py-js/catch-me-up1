import type { MessageLogSnapshot } from "@/lib/streaming/diagnostics";

export interface DiagnosticInput {
  now: number;
  page: string;
  player: { status: string; currentTime: number; duration: number | null; lastEventAt: number | null };
  messages: MessageLogSnapshot;
  /** The most recent answer from /api/catch-up, if any. */
  catchUp: { httpStatus?: number; error?: string; message?: string; hint?: string; cached?: boolean } | null;
  /** The server's own view of what is configured (booleans and names only; see /api/catch-up GET). */
  server: unknown;
}

const ago = (now: number, at: number) => Math.round((now - at) / 100) / 10;

/**
 * One block of plain text to paste when something is not working. It contains no secrets: only player state,
 * the shape of the messages the player sent, the last API answer, and which settings exist (never their values).
 */
export function buildDiagnosticReport(i: DiagnosticInput): string {
  const report = {
    generatedAt: new Date(i.now).toISOString(),
    page: i.page,
    player: {
      status: i.player.status,
      positionSeconds: Math.round(i.player.currentTime * 10) / 10,
      durationSeconds: i.player.duration,
      lastEventSecondsAgo: i.player.lastEventAt === null ? null : ago(i.now, i.player.lastEventAt),
    },
    playerMessages: {
      total: i.messages.total,
      accepted: i.messages.accepted,
      rejected: i.messages.rejected,
      samples: i.messages.samples.map((m) => ({ ...m, at: undefined, secondsAgo: ago(i.now, m.at) })),
      recent: i.messages.recent.slice(-10).map((m) => ({ ...m, at: undefined, secondsAgo: ago(i.now, m.at) })),
    },
    catchUpRequest: i.catchUp,
    server: i.server,
  };
  return JSON.stringify(report, null, 2);
}
