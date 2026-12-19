import type { ReactNode } from 'react';
import { SettingsHelp } from '@/components/settings/settings-help';
import { PageTitleProvider } from '@/components/settings/page-title';
import { SettingsNav } from '@/components/settings/settings-nav';
import { PageHeader } from '@/components/ui/page-header';
import type { SettingsSection } from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';

/**
 * Settings frame: section list on the left (a horizontal list on narrow screens),
 * content on the right with a max width. Server component: no client JS.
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
  /** Settings or Administration: the title and the menu label follow it. */
  area?: 'settings' | 'administration';
  children: ReactNode;
}) {
  const activeSection = sections.find((section) => section.id === activeId);
  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      {activeId && activeSection ? (
        <SettingsHelp
          pageId={activeId}
          heading={staffCopy.settings.sections[activeSection.copyKey]}
        />
      ) : (
        <PageHeader
          title={
            area === 'administration' ? staffCopy.administration.title : staffCopy.settings.title
          }
        />
      )}
      <div
        className={
          area === 'settings' ? 'settings-layout settings-layout-single' : 'settings-layout'
        }
      >
        {area === 'settings' ? null : <SettingsNav sections={sections} activeId={activeId} />}
        <div className={wide ? 'settings-content settings-content-wide' : 'settings-content'}>
          <section className="form-card settings-card" data-testid="settings-card">
            <PageTitleProvider
              title={activeSection ? staffCopy.settings.sections[activeSection.copyKey] : ''}
            >
              {children}
            </PageTitleProvider>
          </section>
        </div>
      </div>
    </div>
  );
}
