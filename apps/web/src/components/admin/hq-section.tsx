import type { ReactNode } from 'react';

/**
 * One section of an HQ page: a box with a bold heading, a one-line description under it and a
 * divider, then the content. The same look for every section of the hospital page.
 */
export function HqSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="hq-form-card">
      <header className="hq-form-head hq-section-head">
        <h2 className="section-heading">{title}</h2>
        {description ? <p className="type-small text-muted-foreground">{description}</p> : null}
      </header>
      <div className="hq-form-body">{children}</div>
    </section>
  );
}
