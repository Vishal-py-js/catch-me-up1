import Link from "next/link";
import { LocalHistoryMigrator } from "@/components/library/LocalHistoryMigrator";
import { buttonVariants } from "@/components/ui/button";
import { getDisplayName } from "@/lib/library/profile";
import { getCurrentUser } from "@/lib/supabase/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { cn } from "@/lib/utils";
import { AccountMenu } from "./AccountMenu";

/** Reads the session; render inside <Suspense>. */
export async function UserMenu() {
  if (!isSupabaseConfigured()) return null;
  const user = await getCurrentUser();
  if (!user) {
    return (
      <Link href="/login" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "bg-black/30")}>
        Sign in
      </Link>
    );
  }
  const name = (await getDisplayName(user.id).catch(() => null)) ?? user.email?.split("@")[0] ?? "Account";
  return (
    <>
      <LocalHistoryMigrator />
      <AccountMenu name={name} email={user.email} />
    </>
  );
}
