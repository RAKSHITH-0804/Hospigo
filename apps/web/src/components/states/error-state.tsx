import { CircleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';

/** A failed load: icon, the message (announced at once) and a Retry button. */
export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="kit-state" data-tone="danger" data-slot="error-state">
      <span className="kit-state-icon" aria-hidden="true">
        <CircleAlert className="size-5" />
      </span>
      <p className="type-label">{message}</p>
      <Button type="button" variant="outline" className="touch-target" onClick={onRetry}>
        {staffCopy.states.retry}
      </Button>
    </div>
  );
}
