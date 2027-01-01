import type { ProviderId } from "./types";

/**
 * Remembers which provider recently worked after a failover, so the next play does not
 * wait on a provider that just failed. It expires, so a short outage never pins viewers to the backup.
 */
const KEY = "lumen:provider:v1";
export const PREFERENCE_TTL_MS = 30 * 60 * 1000;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // storage blocked (private mode, etc.)
  }
}

export function getPreferredProvider(now = Date.now(), storage: StorageLike | null = defaultStorage()): ProviderId | null {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { id?: unknown; until?: unknown };
    if (typeof parsed.id === "string" && /^[a-z0-9_-]{1,30}$/.test(parsed.id) && typeof parsed.until === "number" && parsed.until > now) {
      return parsed.id;
    }
    storage?.removeItem(KEY);
  } catch {
    /* ignore corrupt values */
  }
  return null;
}

export function rememberProvider(id: ProviderId, now = Date.now(), storage: StorageLike | null = defaultStorage()) {
  try {
    storage?.setItem(KEY, JSON.stringify({ id, until: now + PREFERENCE_TTL_MS }));
  } catch {
    /* ignore */
  }
}
