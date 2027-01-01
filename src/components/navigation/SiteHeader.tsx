import { Suspense } from "react";
import { Brand } from "./Brand";
import { HeaderFrame } from "./HeaderFrame";
import { NavLinks, NavLinksFallback } from "./NavLinks";
import { SearchBox } from "./SearchBox";
import { UserMenu } from "./UserMenu";

/** Static stand-in while the client parts resolve (reading the path needs a Suspense boundary). */
function HeaderFallback() {
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-white/10 bg-background/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-[1500px] items-center gap-6 px-4 md:px-10">
        <Brand />
        <NavLinksFallback />
      </div>
    </header>
  );
}

export function SiteHeader() {
  return (
    <Suspense fallback={<HeaderFallback />}>
      <HeaderFrame>
        <Brand />
        <NavLinks />
        <div className="ml-auto flex items-center gap-3">
          <SearchBox />
          <Suspense fallback={<div className="size-9" aria-hidden />}>
            <UserMenu />
          </Suspense>
        </div>
      </HeaderFrame>
    </Suspense>
  );
}
