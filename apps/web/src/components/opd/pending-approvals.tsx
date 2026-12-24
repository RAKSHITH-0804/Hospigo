'use client';

import { useNotificationCount } from '@/components/notifications/notifications-provider';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';

const copy = staffCopy.opd.approvals;

/** The number of requests waiting for the signed-in person's decision (0 when they cannot decide). */
export const usePendingApprovals = (): number => useNotificationCount('refunds');

/**
 * A number badge that is not there at zero (the label says what it counts). The number comes from the one poll of the
 * notifications provider (config/notifications.ts), which only asks people who may approve.
 */
export function PendingBadge() {
  const count = usePendingApprovals();
  if (count <= 0) {
    return null;
  }
  return (
    <span className="count-badge" aria-label={fill(copy.badge, { count })}>
      {count}
    </span>
  );
}
