'use client';

import * as navigation from 'next/navigation';
import { useEffect, useRef } from 'react';

/** Always defined in the app; the fallback keeps specs that mock next/navigation working. */
const useSearch: () => URLSearchParams | null = navigation.useSearchParams ?? (() => null);

/**
 * Opens what the address asks for (`?key=value`, set by the top bar search), then takes the value out of the address,
 * so choosing the same record again opens it again and a refresh does not.
 */
export function useDeepLink(key: string, apply: (value: string) => void): void {
  const value = useSearch()?.get(key) ?? null;
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    if (!value) return;
    applyRef.current(value);
    // a moment later: the router has to be listening to history changes, also on a freshly loaded page
    const timer = setTimeout(() => {
      const url = new URL(window.location.href);
      if (!url.searchParams.has(key)) return;
      url.searchParams.delete(key);
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }, 0);
    return () => clearTimeout(timer);
  }, [key, value]);
}
