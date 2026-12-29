import { Phone } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { PersonAvatar } from '@/components/ui/person-avatar';
import { cn } from '@/lib/utils';

export type PersonFact = { label: string; value: ReactNode };

/**
 * The card under a page title that says who the page is about: picture, name and one line, then a few
 * facts side by side, then the buttons. Only pass facts the screen really has.
 */
export function PersonHeader({
  id,
  name,
  line,
  phone,
  facts = [],
  actions,
  avatarLabel,
  className,
  testId,
  nameAs: Name = 'p',
}: {
  id: string;
  name: string;
  /** "UHID · 26 Y / Female". */
  line?: ReactNode;
  phone?: string;
  facts?: readonly PersonFact[];
  actions?: ReactNode;
  /** Names the initials for screen readers (left out, they are decoration). */
  avatarLabel?: string;
  className?: string;
  testId?: string;
  /** `h2` when the name is the heading a person looks for (the page title says something else). */
  nameAs?: 'p' | 'h2';
}) {
  return (
    <div className={cn('ui-person-header-wrap', className)} data-testid={testId}>
      <section
        className="ui-person-header"
        aria-label={name}
        data-facts={facts.length}
        style={{ '--facts': Math.max(1, facts.length) } as CSSProperties}
      >
        <div className="ui-person-header-person">
          <PersonAvatar id={id} name={name} size="lg" label={avatarLabel} />
          <div className="min-w-0">
            <Name className="ui-person-header-name">{name}</Name>
            {line ? <p className="ui-person-header-line">{line}</p> : null}
            {phone ? (
              <p className="ui-person-header-line">
                <Phone aria-hidden="true" />
                {phone}
              </p>
            ) : null}
          </div>
        </div>
        {facts.length > 0 ? (
          <dl className="ui-person-header-facts">
            {facts.map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {actions ? <div className="ui-person-header-actions">{actions}</div> : null}
      </section>
    </div>
  );
}
