'use client';

import * as navigation from 'next/navigation';
import { useEffect, useState } from 'react';
import { Breadcrumb, type Crumb } from '@/components/ui/breadcrumb';
import { staffCopy } from '@/config/staff-copy';
import { useCrumbOverride } from '@/lib/nav/crumb-override';

/**
 * The breadcrumb above a page: menu section / the page the person is on. The last part comes from the menu
 * data (`pageFor`), so it is in the first paint. Only for a page no menu knows is it read from the page's own title,
 * again whenever the page's content changes (a page can arrive after its loading skeleton).
 */
/** Always defined in the app; the fallbacks keep specs that mock next/navigation working. */
const usePath: () => string | null = navigation.usePathname ?? (() => null);
const useSearch: () => URLSearchParams | null = navigation.useSearchParams ?? (() => null);

export function TopbarCrumbs({
  crumbs,
  pageFor,
}: {
  crumbs: readonly Crumb[];
  pageFor: (tab: string | null) => string | undefined;
}) {
  const pathname = usePath() ?? '';
  const query = useSearch();
  const search = query?.toString() ?? '';
  const known = pageFor(query?.get('tab') ?? null);
  const address = `${pathname}?${search}`;
  // kept with the address it was read on, so a title never shows on the next page
  const [title, setTitle] = useState({ address: '', text: '' });

  useEffect(() => {
    if (known) return;
    const main = document.querySelector('main');
    let frame = 0;
    const read = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // the home page's title is a greeting, so it is named here
        const text = (
          pathname === '/app'
            ? staffCopy.nav.dashboard
            : (main?.querySelector('h1')?.textContent ?? '')
        ).trim();
        setTitle((before) =>
          before.address === address && before.text === text ? before : { address, text },
        );
      });
    };
    read();
    const observer = main ? new MutationObserver(read) : null;
    if (main) observer?.observe(main, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [known, pathname, address]);

  const override = useCrumbOverride();
  const page = override ?? known ?? (title.address === address ? title.text : '');
  const last = crumbs[crumbs.length - 1]?.label;
  const items = page && page !== last ? [...crumbs, { label: page }] : crumbs;
  return items.length ? <Breadcrumb items={items} /> : null;
}
