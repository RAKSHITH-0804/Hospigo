import type { ReactNode } from 'react';

/** One block of the profile workspace: a head (icon and title) over its body. */
export function ProfileBlock({
  title,
  icon,
  hint,
  children,
}: {
  title: string;
  icon: ReactNode;
  /** A short explanation: a hover tip on the head, and read by screen readers. */
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="profile-block" aria-label={title}>
      <div className="profile-block-head" title={hint}>
        {icon}
        <h2>{title}</h2>
      </div>
      {hint ? <p className="sr-only">{hint}</p> : null}
      <div className="profile-block-body">{children}</div>
    </section>
  );
}
