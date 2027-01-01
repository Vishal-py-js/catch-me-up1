import { VIDY_IFRAME_ALLOW, buildVidyUrl, getAllowedOrigins, parseVidyMessage } from "../vidy";
import type { StreamingProvider } from "../types";

export const vidyProvider: StreamingProvider = {
  id: "vidy",
  label: "Vidy",
  allowedOrigins: getAllowedOrigins,
  iframeAllow: VIDY_IFRAME_ALLOW,
  supports: () => true,
  resume: "url",
  buildUrl: (target, { startAt, color }) => buildVidyUrl(target, { progress: startAt, color }),
  createParser: () => {
    // Vidy reports every tick twice (once as currentTime, once as timestamp). The repeat adds nothing, so it is
    // reported as plain liveness instead of a second position event.
    let last: { event: string; time: number } | null = null;
    return {
      parse(data, origin) {
        const result = parseVidyMessage(data, origin);
        if (!result.ok) return result;
        // MEDIA_DATA is Vidy's periodic heartbeat. Its contents are never kept.
        if (result.message.kind !== "player") return { ok: true, message: { kind: "alive", detail: "MEDIA_DATA" } };

        const m = result.message;
        const repeat = m.event === "timeupdate" && last?.event === "timeupdate" && Math.abs(last.time - m.currentTime) < 0.005;
        last = { event: m.event, time: m.currentTime };
        return repeat ? { ok: true, message: { kind: "alive", detail: "duplicate" } } : { ok: true, message: m };
      },
    };
  },
};
