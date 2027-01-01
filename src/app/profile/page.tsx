import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/actions/auth";
import { ProfileForm } from "@/components/library/ProfileForm";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getDisplayName, getLibraryCounts } from "@/lib/library/profile";
import { requireUser } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Profile", robots: { index: false } };

async function ProfileContent() {
  const user = await requireUser("/profile");
  const [name, counts] = await Promise.all([
    getDisplayName(user.id).catch(() => null),
    createClient().then((c) => getLibraryCounts(c, user.id)).catch(() => null),
  ]);
  return (
    <div className="grid gap-12 md:grid-cols-2">
      <section aria-labelledby="account-heading">
        <h2 id="account-heading" className="mb-4 font-display text-3xl">Account</h2>
        <p className="mb-6 text-sm text-muted">{user.email}</p>
        <ProfileForm displayName={name ?? user.email?.split("@")[0] ?? ""} />
        <form action={signOut} className="mt-8">
          <Button type="submit" variant="outline">Sign out</Button>
        </form>
      </section>
      <section aria-labelledby="library-heading">
        <h2 id="library-heading" className="mb-4 font-display text-3xl">Your library</h2>
        <ul className="space-y-3 text-sm">
          <li>
            <Link href="/watchlist" className="text-foreground underline underline-offset-4">Watchlist</Link>
            <span className="text-muted">{counts ? `, ${counts.watchlist} saved` : ""}</span>
          </li>
          <li>
            <Link href="/history" className="text-foreground underline underline-offset-4">Watch history</Link>
            <span className="text-muted">{counts ? `, ${counts.history} titles` : ""}</span>
          </li>
        </ul>
      </section>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <div className="mx-auto w-full max-w-[1500px] px-5 pb-8 pt-28 md:px-10">
      <PageHeader eyebrow="Account" title="Profile" />
      <Suspense fallback={<Skeleton className="h-64 w-full" aria-busy="true" />}>
        <ProfileContent />
      </Suspense>
    </div>
  );
}
