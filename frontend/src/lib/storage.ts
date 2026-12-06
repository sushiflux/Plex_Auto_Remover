/**
 * Browser storage that never throws. When storage is refused (private mode, policy) values live in memory
 * for the rest of the session, so callers behave the same either way.
 */
const memory = new Map<string, string>();

export function readStore(key: string): string | null {
  try {
    const v = window.localStorage.getItem(key);
    if (v !== null) return v;
  } catch {
    // storage refused, fall through to memory
  }
  return memory.get(key) ?? null;
}

export function writeStore(key: string, value: string): void {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // the memory copy above keeps it for this session
  }
}

export function removeStore(key: string): void {
  memory.delete(key);
  try {
    window.localStorage.removeItem(key);
  } catch {
    // nothing to do
  }
}

export function removeStoreByPrefix(prefix: string): void {
  for (const key of Array.from(memory.keys())) if (key.startsWith(prefix)) memory.delete(key);
  try {
    for (const key of Object.keys(window.localStorage)) if (key.startsWith(prefix)) window.localStorage.removeItem(key);
  } catch {
    // nothing to do
  }
}
