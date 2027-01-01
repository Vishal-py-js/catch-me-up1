/**
 * The viewer's chosen video source (for example Vidy or BingeAPI), remembered on this device.
 * It is a preference, not a fallback: nothing here ever switches sources by itself.
 */
const KEY = "lumen:source:v1";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // storage blocked
  }
}

export function getSavedSource(storage: StorageLike | null = defaultStorage()): string | null {
  try {
    const id = storage?.getItem(KEY);
    return id && /^[a-z0-9_-]{1,30}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function saveSource(id: string, storage: StorageLike | null = defaultStorage()) {
  try {
    storage?.setItem(KEY, id);
  } catch {
    /* ignore */
  }
}
