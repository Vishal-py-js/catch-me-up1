"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { safeNextPath } from "@/lib/auth/redirect";
import { getSiteUrl } from "@/lib/site-url";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

export type AuthState = { error?: string; message?: string } | undefined;

const credentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  // Supabase (bcrypt) ignores anything past 72 bytes.
  password: z.string().min(8).max(72),
});

const NOT_CONFIGURED = "Accounts are not set up on this server yet.";
const INVALID = "Enter a valid email address and a password of at least 8 characters.";

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  if (!isSupabaseConfigured()) return { error: NOT_CONFIGURED };
  const parsed = credentials.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { error: INVALID };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (error.code === "email_not_confirmed") return { error: "Confirm your email address first, then sign in." };
    return { error: "That email and password don't match." };
  }
  redirect(safeNextPath(String(formData.get("next") ?? "")));
}

export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  if (!isSupabaseConfigured()) return { error: NOT_CONFIGURED };
  const parsed = credentials.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { error: INVALID };

  const next = safeNextPath(String(formData.get("next") ?? ""));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: { emailRedirectTo: `${await getSiteUrl()}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) {
    if (error.code === "weak_password") return { error: "Choose a stronger password." };
    if (error.status === 429) return { error: "Too many attempts. Try again in a few minutes." };
    return { error: "We couldn't create that account. Try again." };
  }
  // With email confirmation enabled there is no session yet.
  if (data.session) redirect(next);
  return { message: "Check your inbox to confirm your email address, then sign in." };
}

export async function signOut() {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  redirect("/");
}
