'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId } from 'react';
import type { SettingsCategory } from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.settings;

/**
 * The navigation inside one category: a category selector and the list of its pages. On a narrow screen the list
 * gives way to a second selector (CSS), so nothing scrolls sideways.
 */
export function SettingsLocalNav({
  categories,
  activeId,
}: {
  categories: readonly SettingsCategory[];
  activeId: string;
}) {
  const router = useRouter();
  const categoryId = useId();
  const pageId = useId();
  const current = categories.find((c) => c.sections.some((s) => s.id === activeId));
  if (!current) return null;

  return (
    <aside className="form-card settings-local">
      <div className="settings-local-field">
        <label htmlFor={categoryId}>{copy.categoryLabel}</label>
        <select
          id={categoryId}
          value={current.id}
          onChange={(e) => {
            const next = categories.find((c) => c.id === e.target.value);
            if (next) router.push(next.sections[0]!.route);
          }}
        >
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {copy.categories[c.id]}
            </option>
          ))}
        </select>
      </div>
      <nav aria-label={copy.navAria} className="settings-local-links">
        {current.sections.map((section) => (
          <Link
            key={section.id}
            href={section.route}
            aria-current={section.id === activeId ? 'page' : undefined}
            className="settings-local-link"
          >
            {copy.sections[section.copyKey]}
          </Link>
        ))}
      </nav>
      <div className="settings-local-field settings-local-page">
        <label htmlFor={pageId}>{copy.pageLabel}</label>
        <select
          id={pageId}
          value={activeId}
          onChange={(e) => {
            const next = current.sections.find((s) => s.id === e.target.value);
            if (next) router.push(next.route);
          }}
        >
          {current.sections.map((s) => (
            <option key={s.id} value={s.id}>
              {copy.sections[s.copyKey]}
            </option>
          ))}
        </select>
      </div>
    </aside>
  );
}
