"use client";

import { cn } from "@/lib/utils";

export interface SourceOption {
  id: string;
  label: string;
  /** False when this source cannot play the current title (for example specials on some sources). */
  supported: boolean;
}

/** A segmented control for choosing the video source. Switching is always the viewer's choice. */
export function SourceTabs({ options, activeId, onSelect }: { options: SourceOption[]; activeId: string; onSelect: (id: string) => void }) {
  return (
    <div className="flex items-center gap-3">
      <span className="hidden text-xs font-medium uppercase tracking-[0.16em] text-muted sm:inline">Source</span>
      <div role="radiogroup" aria-label="Video source" className="inline-flex rounded-full border border-white/15 bg-white/[0.04] p-1 backdrop-blur">
        {options.map((o) => {
          const active = o.id === activeId;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={!o.supported}
              title={o.supported ? `Play with ${o.label}` : `${o.label} can't play this title`}
              onClick={() => onSelect(o.id)}
              className={cn(
                "rounded-full px-4 py-1.5 text-sm font-medium transition-[background-color,color,box-shadow] duration-200 motion-reduce:transition-none",
                active
                  ? "bg-accent text-accent-ink shadow-[0_4px_16px_-4px_rgba(227,164,58,0.7)]"
                  : "text-muted hover:bg-white/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
