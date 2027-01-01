"use client";

import { useOptimistic, useTransition } from "react";
import { removeHistoryItem } from "@/app/actions/library";
import type { ProgressEntry } from "@/types/library";
import { ContinueRail } from "./ContinueWatching";

/** Signed-in variant: items come from the database; removal is optimistic. */
export function ServerContinueWatching({ items }: { items: ProgressEntry[] }) {
  const [, startTransition] = useTransition();
  const [visible, hide] = useOptimistic(items, (current, key: string) => current.filter((e) => e.key !== key));
  return (
    <ContinueRail
      items={visible}
      onRemove={(key) =>
        startTransition(async () => {
          hide(key);
          await removeHistoryItem(key);
        })
      }
    />
  );
}
