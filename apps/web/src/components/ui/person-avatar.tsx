import { initialsOf } from '@/lib/patients/overview';
import { cn } from '@/lib/utils';

/** Calm tints only: green and teal stay for success (palette rule). */
const TONES = ['blue', 'violet', 'amber', 'rose'] as const;

/** The same person always gets the same tint (a stable hash of their id). */
export function toneForId(id: string): (typeof TONES)[number] {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return TONES[hash % TONES.length]!;
}

/**
 * The round initials of a person: `sm` in a queue, `md` in a table, `lg` on the person header card.
 * Decorative (the name is written beside it) unless `label` is given.
 */
export function PersonAvatar({
  id,
  name,
  size = 'md',
  label,
  className,
}: {
  id: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn('ui-avatar', `tone-${toneForId(id)}`, className)}
      data-size={size}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {initialsOf(name)}
    </span>
  );
}
