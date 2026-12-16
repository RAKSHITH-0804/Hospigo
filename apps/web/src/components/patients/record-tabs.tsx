'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.patients.record;
export const RECORD_TAB_OVERVIEW = 'overview';
export const RECORD_TAB_VISITS = 'visits';
export const RECORD_TAB_BILLS = 'bills';
export const RECORD_TAB_REPORTS = 'reports';

const TAB_VALUES: readonly string[] = [
  RECORD_TAB_OVERVIEW,
  RECORD_TAB_VISITS,
  RECORD_TAB_BILLS,
  RECORD_TAB_REPORTS,
];

export function isRecordTab(value: string | null | undefined): value is string {
  return typeof value === 'string' && TAB_VALUES.includes(value);
}

const RecordTabContext = createContext<((tab: string) => void) | null>(null);

/**
 * "View all visits" and "View all bills" of the Overview tab: they switch to that tab of the SAME page (no new
 * page). The rest of the Overview stays a server-rendered block.
 */
export function ViewAllTabLink({ tab, children }: { tab: string; children: ReactNode }) {
  const select = useContext(RecordTabContext);
  return (
    <button
      type="button"
      className="record-view-all"
      disabled={!select}
      onClick={() => select?.(tab)}
    >
      {children}
    </button>
  );
}

/**
 * The only interactive part of the record page (tab switch). The three panels are rendered on
 * the server and passed in as props, so they add nothing to the client bundle.
 */
export function RecordTabs({
  overview,
  visits,
  bills,
  reports,
  initialTab = RECORD_TAB_OVERVIEW,
}: {
  overview: ReactNode;
  visits: ReactNode;
  bills: ReactNode;
  /** The scan reports of the patient; the tab is absent when it is not given (Radiology off, or no right to see it). */
  reports?: ReactNode;
  /** Which tab opens first (the visits pager links reopen the visits tab). */
  initialTab?: string;
}) {
  const [tab, setTab] = useState(
    isRecordTab(initialTab) && (initialTab !== RECORD_TAB_REPORTS || reports)
      ? initialTab
      : RECORD_TAB_OVERVIEW,
  );
  return (
    <RecordTabContext.Provider value={setTab}>
      <Tabs
        items={[
          { value: RECORD_TAB_OVERVIEW, label: copy.tabOverview },
          { value: RECORD_TAB_VISITS, label: copy.tabVisits },
          { value: RECORD_TAB_BILLS, label: copy.tabBills },
          ...(reports ? [{ value: RECORD_TAB_REPORTS, label: copy.tabReports }] : []),
        ]}
        value={tab}
        onChange={setTab}
      />
      <TabPanel when={RECORD_TAB_OVERVIEW} value={tab}>
        {overview}
      </TabPanel>
      <TabPanel when={RECORD_TAB_VISITS} value={tab}>
        {visits}
      </TabPanel>
      <TabPanel when={RECORD_TAB_BILLS} value={tab}>
        {bills}
      </TabPanel>
      {reports ? (
        <TabPanel when={RECORD_TAB_REPORTS} value={tab}>
          {reports}
        </TabPanel>
      ) : null}
    </RecordTabContext.Provider>
  );
}
