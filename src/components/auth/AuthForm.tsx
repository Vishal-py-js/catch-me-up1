"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signIn, signUp, type AuthState } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const fieldClass =
  "h-11 w-full rounded-md border border-line bg-surface px-3 text-base placeholder:text-muted focus:border-muted focus:outline-none";

export function AuthForm({ mode, next }: { mode: "signin" | "signup"; next: string }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(mode === "signin" ? signIn : signUp, undefined);
  const query = (m: string) => `/login?${new URLSearchParams({ ...(m === "signup" ? { mode: m } : {}), next }).toString()}`;

  return (
    <div className="w-full max-w-sm">
      <div className="mb-8 flex gap-6 border-b border-line" role="tablist" aria-label="Account">
        {(
          [
            ["signin", "Sign in"],
            ["signup", "Create account"],
          ] as const
        ).map(([m, label]) => (
          <Link
            key={m}
            href={query(m)}
            role="tab"
            aria-selected={mode === m}
            className={cn(
              "-mb-px border-b-2 pb-3 text-sm font-medium",
              mode === m ? "border-accent text-foreground" : "border-transparent text-muted hover:text-foreground",
            )}
          >
            {label}
          </Link>
        ))}
      </div>

      <form action={action} className="space-y-4" noValidate>
        <input type="hidden" name="next" value={next} />
        <label className="block text-sm">
          <span className="mb-1.5 block text-muted">Email</span>
          <input name="email" type="email" autoComplete="email" required className={fieldClass} />
        </label>
        <label className="block text-sm">
          <span className="mb-1.5 block text-muted">Password</span>
          <input
            name="password"
            type="password"
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            minLength={8}
            maxLength={72}
            required
            className={fieldClass}
          />
          {mode === "signup" && <span className="mt-1.5 block text-xs text-muted">At least 8 characters.</span>}
        </label>
        {state?.error && (
          <p role="alert" className="text-sm text-danger">
            {state.error}
          </p>
        )}
        {state?.message && (
          <p role="status" className="rounded-md border border-line bg-surface p-3 text-sm">
            {state.message}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? "One moment…" : mode === "signin" ? "Sign in" : "Create account"}
        </Button>
      </form>
    </div>
  );
}
