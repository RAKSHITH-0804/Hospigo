import { CalendarDays } from 'lucide-react';
import { weekdayDate } from '@/lib/format-datetime';

/** Today (or a given day) in words, beside a page title. */
export function DateChip({ date = new Date() }: { date?: Date }) {
  return (
    <p className="ui-date-chip">
      <CalendarDays aria-hidden="true" />
      {/* the server's and the browser's clock can straddle midnight */}
      <span suppressHydrationWarning>{weekdayDate(date)}</span>
    </p>
  );
}
