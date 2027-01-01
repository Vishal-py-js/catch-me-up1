"use client";

import { useState } from "react";
import { ClipboardCopy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildDiagnosticReport, type DiagnosticInput } from "@/lib/diagnostics";
import { getMessageLog } from "@/lib/streaming";
import { usePlayerStore } from "@/stores/playerStore";

/**
 * Development only. Collects what is needed to work out why a recap is not working: what the player has been sending,
 * what the server answered, and which settings exist. It contains no secrets, so it is safe to paste into a chat or issue.
 */
export function DiagnosticsDisclosure({ lastRequest }: { lastRequest: DiagnosticInput["catchUp"] }) {
  const [report, setReport] = useState<string | null>(null);
  const [copied, setCopied] = useState<"yes" | "blocked" | null>(null);
  const [busy, setBusy] = useState(false);
  if (process.env.NODE_ENV === "production") return null;

  async function collect() {
    setBusy(true);
    let server: unknown = { unavailable: true };
    try {
      // probe=1 also tests the OpenSubtitles and Gemini connections (cheap calls; no downloads, no tokens)
      const res = await fetch("/api/catch-up?probe=1");
      server = res.ok ? await res.json() : { httpStatus: res.status };
    } catch {
      server = { unreachable: true };
    }
    const p = usePlayerStore.getState();
    const text = buildDiagnosticReport({
      now: Date.now(),
      page: window.location.pathname + window.location.search,
      player: { status: p.status, currentTime: p.currentTime, duration: p.duration, lastEventAt: p.lastEventAt },
      messages: getMessageLog(),
      catchUp: lastRequest,
      server,
    });
    setReport(text);
    setBusy(false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("blocked"); // clipboard access can be denied; the text below can be copied by hand
    }
  }

  return (
    <details className="mt-8 border-t border-line pt-4 text-xs text-muted">
      <summary className="cursor-pointer select-none hover:text-foreground">Diagnostics (development only)</summary>
      <div className="mt-3 space-y-3">
        <p className="leading-relaxed">
          Collects what the player has been sending, what the server answered, and which settings exist (never their values). It also
          tests your OpenSubtitles and Gemini connections, which takes a few seconds and uses no downloads or tokens.
        </p>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void collect()}>
          <ClipboardCopy /> {busy ? "Testing connections…" : "Copy diagnostics"}
        </Button>
        {copied === "yes" && <p role="status">Copied to your clipboard.</p>}
        {copied === "blocked" && <p role="status">Your browser blocked copying. Select the text below and copy it.</p>}
        {report && (
          <textarea
            readOnly
            value={report}
            rows={10}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="Diagnostics report"
            className="w-full rounded-md border border-line bg-black/60 p-2 font-mono text-[11px] leading-snug text-foreground/80"
          />
        )}
      </div>
    </details>
  );
}
