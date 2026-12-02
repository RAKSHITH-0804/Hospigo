'use client';

import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { runWithLeaveGuard } from '@/lib/use-unsaved-guard';
import { backTarget, recordPage } from './back-logic';

type NavHistoryValue = { target: string | null; goBack: () => void };
const NavHistoryContext = createContext<NavHistoryValue>({ target: null, goBack: () => undefined });

/**
 * Remembers, in memory only (paths, nothing else, nothing in storage), the pages opened inside the app
 * during this visit, so the Back button can return to the last page the person opened. A refresh or a
 * page opened directly starts a new list, and Back then goes to the parent page of the route.
 */
export function NavHistoryProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const [stack, setStack] = useState<string[]>(() => recordPage([], pathname, false));
  const wentBack = useRef(false);

  useEffect(() => {
    const onPop = () => {
      wentBack.current = true;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    setStack((current) => recordPage(current, pathname, wentBack.current));
    wentBack.current = false;
  }, [pathname]);

  const target = backTarget(stack, pathname);
  const goBack = useCallback(() => {
    if (!target) {
      return;
    }
    runWithLeaveGuard(() => {
      wentBack.current = true;
      router.push(target);
    });
  }, [target, router]);

  const value = useMemo(() => ({ target, goBack }), [target, goBack]);
  return <NavHistoryContext.Provider value={value}>{children}</NavHistoryContext.Provider>;
}

export function useBack(): NavHistoryValue {
  return useContext(NavHistoryContext);
}
