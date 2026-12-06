import { useEffect, useSyncExternalStore } from 'react';

/**
 * Counts the dialogs that currently own the screen (confirm, about, manual, results, the drawer).
 * The live helper waits while the count is above zero.
 */
let count = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function useDialogLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    count += 1;
    emit();
    return () => {
      count -= 1;
      emit();
    };
  }, [active]);
}

export function useDialogOpen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => count > 0,
    () => false,
  );
}
