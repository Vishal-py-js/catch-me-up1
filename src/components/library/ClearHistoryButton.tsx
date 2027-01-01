"use client";

import { useState, useTransition } from "react";
import { clearWatchHistory } from "@/app/actions/library";
import { Button } from "@/components/ui/button";

/** Two-step confirmation without window.confirm. */
export function ClearHistoryButton() {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!confirming) {
    return (
      <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
        Clear history
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2" role="alert">
      <p className="text-sm">Remove all watch history?</p>
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await clearWatchHistory();
            if (res.ok) setConfirming(false);
            else setError(true);
          })
        }
      >
        Yes, clear it
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
        Cancel
      </Button>
      {error && <p className="text-sm text-danger">That didn&apos;t work. Try again.</p>}
    </div>
  );
}
