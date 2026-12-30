import type { ReactNode } from 'react';
import type { ToneName } from '@/components/ui/stat-card';

export type ActionRow = {
  key: string;
  icon: ReactNode;
  tone?: ToneName;
  text: ReactNode;
  /** A text button or link at the right ("Open", "Mark cleaned"). */
  action?: ReactNode;
  testId?: string;
};

/** Rows of things to act on: tinted icon, words, a blue text button; lines between. */
export function ActionList({ items }: { items: readonly ActionRow[] }) {
  return (
    <ul className="ui-action-list">
      {items.map((item) => (
        <li key={item.key} data-testid={item.testId}>
          <span className={`ui-tone-tile tone-${item.tone ?? 'blue'}`} aria-hidden="true">
            {item.icon}
          </span>
          <span className="ui-action-text">{item.text}</span>
          {item.action}
        </li>
      ))}
    </ul>
  );
}
