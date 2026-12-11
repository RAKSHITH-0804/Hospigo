'use client';

import { Pill } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { orderTabs } from '@/config/pharmacy-tab-groups';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.pharmacy;

export type PharmacyTab = { value: string; content: ReactNode };

/**
 * The Pharmacy page: a header and one tab per list the person may use. Tabs are decided on the server
 * (permission), so the content of a tab the person may not see is never sent. With no tab the honest
 * empty state of P1-0 stays.
 */
export function PharmacyHome({
  tabs: unordered,
  initialTab,
  top,
  actions,
}: {
  tabs: readonly PharmacyTab[];
  /** The tab named in the address; used only when the person may see it. */
  initialTab?: string;
  /** Shown between the header and the tabs (the numbers of today). */
  top?: ReactNode;
  /** Buttons at the right of the header (New sale). */
  actions?: ReactNode;
}) {
  // the tabs stand in screen order, grouped (Sell, Stock, Lists, Money, Admin), each group with a small label
  const tabs = orderTabs(unordered);
  const [current, setCurrent] = useState(
    tabs.find((t) => t.value === initialTab)?.value ?? tabs[0]?.value ?? '',
  );
  // a link that only changes ?tab= (a tile of the home numbers) keeps this component mounted: follow the address
  useEffect(() => {
    const wanted = tabs.find((t) => t.value === initialTab)?.value;
    if (wanted) setCurrent(wanted);
  }, [initialTab]);
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.home.title} description={copy.home.description} actions={actions} />
      {top}
      {tabs.length === 0 ? (
        <EmptyState
          title={copy.home.emptyTitle}
          description={copy.home.emptyDescription}
          icon={<Pill className="size-5" />}
        />
      ) : (
        <>
          <Tabs
            idBase="pharmacy"
            items={tabs.map((t) => ({
              value: t.value,
              label: copy.tabs[t.value] ?? t.value,
              group: t.group ? copy.billing.groups[t.group] : undefined,
            }))}
            value={current}
            onChange={setCurrent}
          />
          {tabs.map((t) => (
            <TabPanel key={t.value} idBase="pharmacy" when={t.value} value={current}>
              {t.content}
            </TabPanel>
          ))}
        </>
      )}
    </div>
  );
}
