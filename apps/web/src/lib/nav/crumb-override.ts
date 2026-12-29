import { useSyncExternalStore } from 'react';

/**
 * A page that takes the place of a screen without changing the address (the pen writing page) names the last part
 * of the breadcrumb itself while it is open.
 */
let current: string | null = null;
const listeners = new Set<() => void>();

export function setCrumbOverride(text: string | null) {
  current = text;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCrumbOverride(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
