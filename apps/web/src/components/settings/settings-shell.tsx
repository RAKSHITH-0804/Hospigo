import type { ReactNode } from 'react';
import { SettingsHelp } from '@/components/settings/settings-help';
import { PageTitleProvider } from '@/components/settings/page-title';
import { SettingsLocalNav } from '@/components/settings/settings-local-nav';
import { SettingsNav } from '@/components/settings/settings-nav';
import { Breadcrumb } from '@/components/ui/breadcrumb';
import { PageHeader } from '@/components/ui/page-header';
import {
  categorizeSettingsSections,
  SETTINGS_BASE_ROUTE,
  type SettingsSection,
} from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';

/**
 * The frame of one page. Settings: breadcrumb (Settings / category / page), the category's own navigation on the
 * left and the content on the right. Administration keeps its section list. Server component.
 */
export function SettingsShell({
  sections,
  activeId,
  wide,
  area = 'settings',
  children,
}: {
  sections: readonly SettingsSection[];
  activeId?: string;
  /** A section that needs the whole width of the screen (the print designer). */
  wide?: boolean;
  /** Settings or Administration: the title and the menu follow it. */
  area?: 'settings' | 'administration';
  children: ReactNode;
}) {
  const activeSection = sections.find((section) => section.id === activeId);
  const title = activeSection ? staffCopy.settings.sections[activeSection.copyKey] : '';
  const inSettings = area === 'settings';
  const categories = inSettings ? categorizeSettingsSections(sections) : [];
  const category = categories.find((c) => c.sections.some((s) => s.id === activeId));

  const header = activeSection ? (
    <SettingsHelp pageId={activeSection.id} heading={title} />
  ) : (
    <PageHeader
      title={area === 'administration' ? staffCopy.administration.title : staffCopy.settings.title}
    />
  );
  const content = (
    <div className={wide ? 'settings-content settings-content-wide' : 'settings-content'}>
      {inSettings ? header : null}
      <section className="form-card settings-card" data-testid="settings-card">
        <PageTitleProvider title={title}>{children}</PageTitleProvider>
      </section>
    </div>
  );

  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      {inSettings ? (
        <Breadcrumb
          items={[
            { label: staffCopy.settings.title, href: SETTINGS_BASE_ROUTE },
            ...(category
              ? [{ label: staffCopy.settings.categories[category.id] }, { label: title }]
              : []),
          ]}
        />
      ) : (
        header
      )}
      {inSettings ? (
        <div className={category ? 'settings-workspace' : undefined}>
          {activeSection ? (
            <SettingsLocalNav categories={categories} activeId={activeSection.id} />
          ) : null}
          {content}
        </div>
      ) : (
        <div className="settings-layout">
          <SettingsNav sections={sections} activeId={activeId} />
          {content}
        </div>
      )}
    </div>
  );
}
