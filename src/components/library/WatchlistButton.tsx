"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { Check, Plus } from "lucide-react";
import { setWatchlist } from "@/app/actions/library";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { MediaType } from "@/types/media";

interface Props {
  mediaType: MediaType;
  tmdbId: number;
  initialInList: boolean;
  signedIn: boolean;
  /** Where to return after signing in. */
  nextPath: string;
}

export function WatchlistButton({ mediaType, tmdbId, initialInList, signedIn, nextPath }: Props) {
  const [saved, setSaved] = useState(initialInList);
  const [optimistic, setOptimistic] = useOptimistic(saved);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!signedIn) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(nextPath)}`}
        className={cn(buttonVariants({ variant: "outline", size: "lg" }), "bg-black/30")}
      >
        <Plus /> Watchlist
      </Link>
    );
  }

  function toggle() {
    const next = !saved;
    setError(null);
    startTransition(async () => {
      setOptimistic(next);
      const result = await setWatchlist(mediaType, tmdbId, next);
      if (result.ok) setSaved(next);
      else setError(result.error === "signed_out" ? "Sign in again to use your watchlist." : "That didn't work. Try again.");
    });
  }

  return (
    <div>
      <Button
        type="button"
        size="lg"
        variant="outline"
        className="bg-black/30"
        onClick={toggle}
        aria-pressed={optimistic}
        disabled={pending}
      >
        {optimistic ? <Check /> : <Plus />}
        {optimistic ? "In watchlist" : "Watchlist"}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function WatchlistButtonFallback() {
  return (
    <Button size="lg" variant="outline" className="bg-black/30" disabled>
      <Plus /> Watchlist
    </Button>
  );
}
