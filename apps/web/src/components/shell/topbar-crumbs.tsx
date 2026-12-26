'use client';

import * as navigation from 'next/navigation';
import { useEffect, useState } from 'react';
import { Breadcrumb, type Crumb } from '@/components/ui/breadcrumb';
import { staffCopy } from '@/config/staff-copy';

/**
 * The breadcrumb of the top bar: hospital / section / the page the person is on. The last part is read from the
 * page itself (the current Pharmacy menu item, else the page title) after it has painted, so no page has to pass it.
 */
/** Always defined in the app; the fallbacks keep specs that mock next/navigation working. */
const usePath: () => string | null = navigation.usePathname ?? (() => null);
const useSearch: () => URLSearchParams | null = navigation.useSearchParams ?? (() => null);

export function TopbarCrumbs({ crumbs }: { crumbs: readonly Crumb[] }) {
  const pathname = usePath();
  const search = useSearch()?.toString() ?? '';
  const [page, setPage] = useState('');

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const current = document.querySelector<HTMLElement>('.shell-nav [aria-current="page"]');
      const h1 = document.querySelector<HTMLElement>('main h1');
      // the home page's title is a greeting, so it is named here when no menu item is current
      const home = pathname === '/app' ? staffCopy.nav.dashboard : undefined;
      setPage((current?.textContent ?? home ?? h1?.textContent ?? '').replace(/\d+$/, '').trim());
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, search]);

  const last = crumbs[crumbs.length - 1]?.label;
  const items = page && page !== last ? [...crumbs, { label: page }] : crumbs;
  return <Breadcrumb items={items} />;
}
