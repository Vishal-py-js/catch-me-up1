"use client";

import { useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const arrow =
  "absolute top-[38%] z-10 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-foreground opacity-0 ring-1 ring-white/20 backdrop-blur-md transition-[opacity,background-color,color,transform] duration-200 hover:scale-110 hover:bg-accent hover:text-accent-ink focus-visible:opacity-100 md:flex md:group-hover/rail:opacity-100 motion-reduce:transition-none";

/** Horizontal scroller with edge fades and arrow buttons for mouse users. Hovering one card gently dims its neighbours. */
export function Rail({ children, label }: { children: React.ReactNode; label: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const scroll = (dir: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };
  return (
    <div className="group/rail relative">
      <ul
        ref={ref}
        aria-label={label}
        className="rail rail-fade -mx-5 -mt-3 flex scroll-pl-5 gap-4 overflow-x-auto px-5 pb-4 pt-3 md:-mx-10 md:scroll-pl-10 md:px-10 [&>li]:transition-opacity [&>li]:duration-300 [&:has(>li:hover)>li:not(:hover)]:opacity-55"
      >
        {children}
      </ul>
      <button type="button" onClick={() => scroll(-1)} aria-label={`Scroll ${label} left`} className={`${arrow} left-3`}>
        <ChevronLeft className="size-5" />
      </button>
      <button type="button" onClick={() => scroll(1)} aria-label={`Scroll ${label} right`} className={`${arrow} right-3`}>
        <ChevronRight className="size-5" />
      </button>
    </div>
  );
}
