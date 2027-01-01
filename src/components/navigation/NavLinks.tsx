"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

const link =
  "relative rounded-md px-3 py-2 text-sm font-medium transition-colors duration-200 after:absolute after:inset-x-3 after:bottom-0.5 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-accent after:transition-transform after:duration-300 hover:text-foreground hover:after:scale-x-100 aria-[current=page]:text-foreground aria-[current=page]:after:scale-x-100 motion-reduce:transition-none";

const ITEMS = [
  { href: "/", label: "Home", always: true },
  { href: "/explore?type=movie", label: "Movies", always: false },
  { href: "/explore?type=tv", label: "Series", always: false },
  { href: "/explore", label: "Explore", always: true },
] as const;

/** Shown while the current path resolves; the same links without an active state. */
export function NavLinksFallback() {
  return (
    <nav className="flex items-center" aria-label="Main">
      {ITEMS.filter((i) => i.always).map((i) => (
        <Link key={i.href} href={i.href} className={cn(link, "text-muted")}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export function NavLinks() {
  const pathname = usePathname();
  const type = useSearchParams().get("type");

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (href === "/explore?type=movie") return (pathname === "/explore" && type === "movie") || pathname.startsWith("/movie/");
    if (href === "/explore?type=tv") return (pathname === "/explore" && type === "tv") || pathname.startsWith("/tv/");
    return pathname === "/explore" && type !== "movie" && type !== "tv";
  };

  return (
    <nav className="flex items-center" aria-label="Main">
      {ITEMS.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={isActive(i.href) ? "page" : undefined}
          className={cn(link, "text-muted", !i.always && "hidden md:inline-block")}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
