import type { ReactNode } from 'react';
import { BlockDescription, CardHeading } from '@/components/settings/page-title';

/** One compact setting: quiet heading, one-line description, then its value and form. */
export function SettingBlock({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="settings-block" aria-label={title}>
      <CardHeading className="section-heading">{title}</CardHeading>
      <BlockDescription>{description}</BlockDescription>
      {children}
    </section>
  );
}
