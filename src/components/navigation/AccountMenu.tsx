"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { signOut } from "@/app/actions/auth";

export function AccountMenu({ name, email }: { name: string; email: string | null }) {
  const pathname = usePathname();
  const ref = useRef<HTMLDetailsElement>(null);

  // Close when clicking elsewhere or pressing Escape.
  useEffect(() => {
    const close = (e: Event) => {
      const el = ref.current;
      if (el?.open && !(e instanceof KeyboardEvent && e.key !== "Escape") && !(e.target instanceof Node && el.contains(e.target))) {
        el.open = false;
      }
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && ref.current && (ref.current.open = false);
    document.addEventListener("click", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  const item = "block rounded px-3 py-2 text-sm hover:bg-raised";
  return (
    // Keyed by path so it closes after navigating.
    <details ref={ref} key={pathname} className="relative">
      <summary
        aria-label="Account menu"
        className="flex size-9 cursor-pointer list-none items-center justify-center rounded-full bg-raised text-sm font-semibold ring-1 ring-line hover:ring-muted [&::-webkit-details-marker]:hidden"
      >
        {name.charAt(0).toUpperCase()}
      </summary>
      <div className="absolute right-0 top-11 w-60 rounded-md border border-line bg-surface p-2 shadow-2xl">
        <div className="border-b border-line px-3 pb-2 pt-1">
          <p className="truncate text-sm font-medium">{name}</p>
          {email && <p className="truncate text-xs text-muted">{email}</p>}
        </div>
        <nav className="py-1" aria-label="Account">
          <Link href="/watchlist" className={item}>Watchlist</Link>
          <Link href="/history" className={item}>Watch history</Link>
          <Link href="/profile" className={item}>Profile</Link>
        </nav>
        <form action={signOut} className="border-t border-line pt-1">
          <button type="submit" className={`${item} w-full text-left`}>Sign out</button>
        </form>
      </div>
    </details>
  );
}
