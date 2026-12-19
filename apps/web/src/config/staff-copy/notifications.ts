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
  } as Record<string, { title: string; line: string; toast?: string }>,
} as const;
