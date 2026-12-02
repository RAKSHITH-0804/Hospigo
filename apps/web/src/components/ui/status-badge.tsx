import { Badge } from '@/components/ui/badge';
import { statusEntry, type StatusKind } from '@/lib/status/status-map';

/**
 * A status as words in a badge. `kind` says which status (visit, payment or refund), `value` is the
 * code from the API. An unknown code is shown as it is (neutral) rather than hidden.
 */
export function StatusBadge({
  kind,
  value,
  label,
}: {
  kind: StatusKind;
  value: string;
  /** Other words than the standard ones (for example the system health). */
  label?: string;
}) {
  const entry = statusEntry(kind, value);
  return (
    <Badge variant={entry?.variant ?? 'neutral'} data-status={`${kind}:${value}`}>
      {label ?? entry?.label ?? value}
    </Badge>
  );
}
