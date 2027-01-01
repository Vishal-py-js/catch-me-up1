"use client";

import { Search } from "lucide-react";
import { useEffect, useRef } from "react";

/**
 * Collapses to a search icon and expands when focused. Press "/" anywhere to jump to it.
 * A plain GET form, so it works without client JavaScript.
 */
export function SearchBox() {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form action="/explore" role="search" className="group/search relative">
      <label className="block">
        <span className="sr-only">Search movies and series (press / to focus)</span>
        <Search className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-4 -translate-y-1/2 text-muted transition-colors group-focus-within/search:text-accent" />
        <input
          ref={input}
          type="search"
          name="q"
          maxLength={100}
          autoComplete="off"
          placeholder="Search titles"
          className="h-10 w-10 cursor-pointer rounded-full border border-white/15 bg-black/30 pl-10 pr-0 text-sm text-transparent outline-none backdrop-blur-md transition-[width,background-color,border-color,box-shadow] duration-300 ease-out placeholder:text-transparent hover:border-white/30 focus:w-56 focus:cursor-text focus:border-accent/70 focus:bg-black/60 focus:pr-4 focus:text-foreground focus:placeholder:text-muted focus:shadow-[0_0_0_4px_rgba(227,164,58,0.15)] sm:w-48 sm:cursor-text sm:pr-9 sm:text-foreground sm:placeholder:text-muted sm:focus:w-72 motion-reduce:transition-none"
        />
        <kbd className="pointer-events-none absolute right-3 z-10 top-1/2 hidden -translate-y-1/2 rounded border border-white/15 px-1.5 text-[10px] font-medium leading-4 text-muted transition-opacity group-focus-within/search:opacity-0 sm:block">
          /
        </kbd>
      </label>
    </form>
  );
}
