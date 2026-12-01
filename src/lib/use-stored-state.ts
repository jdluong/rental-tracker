"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

// Same-tab writes don't fire "storage" events, so writers notify listeners here too.
const listeners = new Set<() => void>();
// Values that couldn't be stored (storage blocked or full): they still work in this tab.
const memory = new Map<string, string>();

function subscribe(onChange: () => void) {
  const fromOtherTab = (e: StorageEvent) => {
    if (e.key) memory.delete(e.key);
    onChange();
  };
  listeners.add(onChange);
  window.addEventListener("storage", fromOtherTab);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", fromOtherTab);
  };
}

function read(key: string): string | null {
  const own = memory.get(key);
  if (own !== undefined) return own;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // storage blocked (e.g. some private modes)
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
    memory.delete(key);
  } catch {
    memory.set(key, value); // works in this tab, but won't be remembered
  }
  for (const l of listeners) l();
}

/**
 * State saved in this browser's localStorage under `key`, so it survives reloads on this device.
 * The server render (and the first client render) uses `parse(null)`, then the saved value.
 */
export function useStoredState<T>(
  key: string,
  parse: (raw: unknown) => T,
): [T, (next: T | ((prev: T) => T)) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  );
  const value = useMemo(() => {
    if (raw === null) return parse(undefined);
    try {
      return parse(JSON.parse(raw));
    } catch {
      return parse(undefined);
    }
  }, [raw, parse]);

  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      const current = (() => {
        const r = read(key);
        try {
          return parse(r === null ? undefined : JSON.parse(r));
        } catch {
          return parse(undefined);
        }
      })();
      const resolved = typeof next === "function" ? (next as (prev: T) => T)(current) : next;
      write(key, JSON.stringify(resolved));
    },
    [key, parse],
  );
  return [value, set];
}
