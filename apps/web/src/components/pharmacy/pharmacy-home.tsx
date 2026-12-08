'use client';

import { Pill } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.pharmacy;

export type PharmacyTab = { value: string; content: ReactNode };

/** Pages that already bring their own cards (no second card around them). */
const OWN_CARDS: readonly string[] = ['opening'];

/**
 * One Pharmacy page: a title, ONE plain line saying what the page is for, and the list the sidebar opened. The sections
 * are chosen in the sidebar (and decided on the server by permission), so there is no tab bar and no row of numbers here.
 * With nothing the person may open, the honest empty state stays.
 */
export function PharmacyHome({
  tabs,
  initialTab,
  actions,
}: {
  tabs: readonly PharmacyTab[];
  /** The list named in the address; the first built list when it is not one the person may see. */
  initialTab?: string;
  /** Buttons at the right of the header (New sale). */
  actions?: ReactNode;
}) {
  const current = tabs.find((t) => t.value === initialTab) ?? tabs[0];
  if (!current) {
    return (
      <div className="section-stack content-container-inner">
        <PageHeader title={copy.home.title} description={copy.home.description} actions={actions} />
        <EmptyState
          title={copy.home.emptyTitle}
          description={copy.home.emptyDescription}
          icon={<Pill className="size-5" />}
        />
      </div>
    );
  }
  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={copy.nav.items[current.value] ?? copy.tabs[current.value] ?? current.value}
        description={copy.nav.purpose[current.value]}
        actions={actions}
      />
      {OWN_CARDS.includes(current.value) ? (
        <div id={`pharmacy-panel-${current.value}`}>{current.content}</div>
      ) : (
        <div
          id={`pharmacy-panel-${current.value}`}
          className="form-card"
          data-testid="pharmacy-page-card"
        >
          {current.content}
        </div>
      )}
    </div>
  );
}
