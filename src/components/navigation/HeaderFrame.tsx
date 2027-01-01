"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

/** Pages that open with a full-bleed banner: the header floats transparently over it until the page scrolls. */
const OVERLAY_PATHS = [/^\/$/, /^\/(movie|tv)\/[^/]+\/?$/];
const SCROLL_THRESHOLD = 24;

function subscribeToScroll(onChange: () => void) {
  window.addEventListener("scroll", onChange, { passive: true });
  return () => window.removeEventListener("scroll", onChange);
}

export function HeaderFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const scrolled = useSyncExternalStore(
    subscribeToScroll,
    () => window.scrollY > SCROLL_THRESHOLD,
    () => false,
  );
  const overlay = OVERLAY_PATHS.some((re) => re.test(pathname));
  const solid = !overlay || scrolled;

  return (
    <header data-solid={solid} className="fixed inset-x-0 top-0 z-40">
      {/* Two layers cross-fade, because a gradient cannot be transitioned into a flat colour. */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 bg-gradient-to-b from-black/80 via-black/30 to-transparent transition-opacity duration-300 motion-reduce:transition-none",
          solid ? "opacity-0" : "opacity-100",
        )}
      />
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 border-b border-white/10 bg-background/80 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.9)] backdrop-blur-xl transition-opacity duration-300 motion-reduce:transition-none",
          solid ? "opacity-100" : "opacity-0",
        )}
      />
      <div className="relative mx-auto flex h-16 w-full max-w-[1500px] items-center gap-3 px-4 sm:gap-6 md:px-10">{children}</div>
    </header>
  );
}
