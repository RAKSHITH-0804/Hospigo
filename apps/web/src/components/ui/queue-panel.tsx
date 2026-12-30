import type { ReactNode } from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Panel } from '@/components/ui/panel';
import { TokenChip } from '@/components/ui/token-chip';

export type QueueRow = { key: string; token?: string; name: string; time?: string; href?: string };

export type QueueCurrent = {
  key?: string;
  status?: { label: string; variant: BadgeVariant };
  token?: string;
  name: string;
  detail?: string;
};

/**
 * The panel beside a queue: who is being seen now (a tinted box), then who is waiting. Show only
 * what the screen already has.
 */
export function QueuePanel({
  title,
  current,
  emptyCurrent,
  waitingTitle,
  rows,
  footer,
}: {
  title: string;
  /** One person, or several (a branch with more than one doctor at work). */
  current?: QueueCurrent | readonly QueueCurrent[];
  /** What to say when nobody is being seen. */
  emptyCurrent?: ReactNode;
  waitingTitle: string;
  rows: readonly QueueRow[];
  footer?: ReactNode;
}) {
  const seen: readonly QueueCurrent[] = current ? [current].flat() : [];
  return (
    <Panel title={title} className="ui-queue-panel">
      {seen.length > 0
        ? seen.map((person) => (
            <div key={person.key ?? person.name} className="ui-queue-current tone-blue">
              {person.status ? (
                <Badge variant={person.status.variant}>{person.status.label}</Badge>
              ) : null}
              {person.token ? <strong className="ui-queue-token">{person.token}</strong> : null}
              <span className="ui-queue-name">{person.name}</span>
              {person.detail ? <small>{person.detail}</small> : null}
            </div>
          ))
        : emptyCurrent}
      <h3 className="ui-queue-waiting">{waitingTitle}</h3>
      <ul className="ui-queue-rows">
        {rows.map((row) => (
          <li key={row.key}>
            {row.token ? <TokenChip>{row.token}</TokenChip> : null}
            <span className="ui-queue-row-name">{row.name}</span>
            {row.time ? <span className="ui-queue-time">{row.time}</span> : null}
          </li>
        ))}
      </ul>
      {footer ? <div className="ui-queue-foot">{footer}</div> : null}
    </Panel>
  );
}
