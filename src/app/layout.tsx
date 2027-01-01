import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Brand } from "@/components/navigation/Brand";
import { SiteHeader } from "@/components/navigation/SiteHeader";
import { StoreHydrator } from "@/components/StoreHydrator";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Lumen — movies and series", template: "%s · Lumen" },
  description: "Discover and watch movies and TV series, with spoiler-free recaps.",
};

export const viewport: Viewport = { themeColor: "#050505" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full">
      <body className="flex min-h-full flex-col">
        <StoreHydrator />
        <SiteHeader />
        <main className="flex-1">{children}</main>
        <footer className="mt-24 border-t border-white/10 bg-black/40">
          <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-8 px-5 py-12 md:flex-row md:items-start md:justify-between md:px-10">
            <div className="max-w-sm">
              <Brand />
              <p className="mt-3 text-sm leading-relaxed text-muted">Discover films and series, watch them, and catch up on what you have missed without a single spoiler.</p>
            </div>
            <nav aria-label="Footer" className="flex gap-x-8 gap-y-2 text-sm">
              {[
                ["/", "Home"],
                ["/explore?type=movie", "Movies"],
                ["/explore?type=tv", "Series"],
                ["/explore", "Explore"],
              ].map(([href, label]) => (
                <Link key={href} href={href} className="text-muted transition-colors duration-200 hover:text-accent">
                  {label}
                </Link>
              ))}
            </nav>
            <p className="max-w-xs text-xs leading-relaxed text-muted">
              Film and series data from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
