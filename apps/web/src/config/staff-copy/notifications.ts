/** Staff copy of the bell in the top bar and its panel. staff-copy/index.ts wires it in. */
export const notificationsCopy = {
  bell: 'Notifications',
  bellNone: 'No new notifications',
  bellCount: '{count} new notifications',
  panelTitle: 'Notifications',
  nothing: 'Nothing new',
  /** One entry per kind in config/notifications.ts: its title, the line with the number, and (refunds) the message. */
  sources: {
    refunds: {
      title: 'Refund requests',
      line: '{count} waiting for approval',
      toast: 'A request is waiting for your approval.',
    },
    leave: {
      title: 'Leave requests',
      line: '{count} waiting for a decision',
    },
    scanReports: {
      title: 'New scan reports',
      line: '{count} new scan reports',
    },
    ipdScanReports: {
      title: 'Inpatient scan reports',
      line: '{count} new reports on patient files',
    },
    ipdRefunds: {
      title: 'Deposit refunds',
      line: '{count} waiting for approval',
      toast: 'A deposit refund is waiting for your approval.',
    },
    ipdCancellations: {
      title: 'Admissions to cancel',
      line: '{count} waiting for your decision',
      toast: 'A request to cancel an admission is waiting for you.',
    },
    ipdDiscounts: {
      title: 'Discounts above charges',
      line: '{count} to put right: no money can be taken or returned on them',
    },
    ipdVisitFees: {
      title: 'Visits with no fee set',
      line: '{count} waiting visits cannot be signed',
    },
  } as Record<string, { title: string; line: string; toast?: string }>,
} as const;
