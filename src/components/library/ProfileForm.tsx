"use client";

import { useActionState } from "react";
import { saveProfile, type ProfileState } from "@/app/actions/library";
import { Button } from "@/components/ui/button";

export function ProfileForm({ displayName }: { displayName: string }) {
  const [state, action, pending] = useActionState<ProfileState, FormData>(saveProfile, undefined);
  return (
    <form action={action} className="max-w-sm space-y-4">
      <label className="block text-sm">
        <span className="mb-1.5 block text-muted">Display name</span>
        <input
          name="displayName"
          defaultValue={displayName}
          maxLength={60}
          required
          className="h-11 w-full rounded-md border border-line bg-surface px-3 text-base focus:border-muted focus:outline-none"
        />
      </label>
      {state?.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      {state?.saved && (
        <p role="status" className="text-sm text-muted">
          Saved.
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}
