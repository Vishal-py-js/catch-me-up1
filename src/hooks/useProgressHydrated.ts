"use client";

import { useSyncExternalStore } from "react";
import { useProgressStore } from "@/stores/progressStore";

/** True once persisted watch progress has been read from localStorage. */
export function useProgressHydrated(): boolean {
  return useSyncExternalStore(
    (onChange) => useProgressStore.persist.onFinishHydration(onChange),
    () => useProgressStore.persist.hasHydrated(),
    () => false,
  );
}
