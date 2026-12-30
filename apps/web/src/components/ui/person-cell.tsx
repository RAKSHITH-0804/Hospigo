import Link from 'next/link';
import type { ReactNode } from 'react';
import { PersonAvatar } from '@/components/ui/person-avatar';

/** A person in a table or a list: initials, the name, and one quiet line ("F · 26 Y · UHID"). */
export function PersonCell({
  id,
  name,
  detail,
  href,
  size = 'md',
}: {
  id: string;
  name: string;
  detail?: ReactNode;
  /** The name is a link when the person may open the record. */
  href?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <span className="ui-person">
      <PersonAvatar id={id} name={name} size={size} />
      <span className="ui-two-line">
        {href ? (
          <Link href={href} className="ui-name-link">
            {name}
          </Link>
        ) : (
          <strong>{name}</strong>
        )}
        {detail ? <small>{detail}</small> : null}
      </span>
    </span>
  );
}
