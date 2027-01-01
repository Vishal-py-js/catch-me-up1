"use client";

import { useEffect } from "react";
import { useProgressStore } from "@/stores/progressStore";

export function StoreHydrator() {
  useEffect(() => {
    void useProgressStore.persist.rehydrate();
  }, []);
  return null;
}
