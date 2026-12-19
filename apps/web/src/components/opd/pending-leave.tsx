'use client';

import { useNotificationCount } from '@/components/notifications/notifications-provider';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';

/** The number of leave requests waiting for the signed-in person's decision (0 when they cannot decide). */
export const usePendingLeave = (): number => useNotificationCount('leave');

/** A number badge that is not there at zero. */
export function PendingLeaveBadge() {
  const count = usePendingLeave();
  if (count <= 0) {
    return null;
  }
  return (
    <span className="count-badge" aria-label={fill(staffCopy.opd.approvals.leaveBadge, { count })}>
      {count}
    </span>
  );
}
