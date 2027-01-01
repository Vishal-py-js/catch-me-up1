import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth/AuthForm";
import { PageHeader } from "@/components/ui/page-header";
import { safeNextPath } from "@/lib/auth/redirect";
import { first, type SearchParams } from "@/lib/params";
import { getCurrentUser } from "@/lib/supabase/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

async function LoginContent({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const next = safeNextPath(first(sp.next));
  if (await getCurrentUser()) redirect(next);

  return (
    <>
      <PageHeader eyebrow="Account" title="Welcome back" description="Sign in to sync your watchlist and history across devices." />
      {!isSupabaseConfigured() ? (
        <p role="status" className="max-w-sm rounded-md border border-line bg-surface p-4 text-sm text-muted">
          Accounts are not set up on this server. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, then restart.
        </p>
      ) : (
        <>
          {first(sp.error) === "callback" && (
            <p role="alert" className="mb-6 max-w-sm text-sm text-danger">
              That confirmation link is invalid or has expired. Sign in, or create the account again.
            </p>
          )}
          <AuthForm mode={first(sp.mode) === "signup" ? "signup" : "signin"} next={next} />
        </>
      )}
    </>
  );
}

export default function LoginPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <div className="mx-auto w-full max-w-[1500px] px-5 pb-8 pt-32 md:px-10">
      <Suspense>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
