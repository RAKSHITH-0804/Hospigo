import { ArrowRight, Settings } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { sessionConfig } from '@/config/session';
import { visibleSettingsSections } from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';

export const metadata: Metadata = { title: staffCopy.pageTitles.settings };

/**
 * /app/settings is the section chooser: one card with a link to every section this person may open (the same list as
 * the sidebar in Settings mode). Without hospital.settings.read (and without a Pharmacy set-up right) the guard gives the
 * usual no-permission redirect to the staff home.
 */
export default async function SettingsIndexPage() {
  const session = await requireKind('HOSPITAL');
  const mayReadHospital = session.permissions?.includes('hospital.settings.read') ?? false;
  const sections = visibleSettingsSections(session.permissions, {
    canSwitchBranch: (session.hospitalWide ?? session.canSwitchBranch) === true,
    enabledModules: (session.enabledModules ?? []).map((m) => m.code),
  }).filter((s) => mayReadHospital || s.group === 'pharmacy');
  if (sections.length === 0) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={staffCopy.settings.title} description={staffCopy.settings.chooseHint} />
      <section
        className="pd-card"
        aria-labelledby="settings-choose-title"
        data-testid="settings-choose"
      >
        <h2 id="settings-choose-title" className="type-section-title">
          {staffCopy.settings.chooseSection}
        </h2>
        <div className="pd-quick-grid settings-choose-grid">
          {sections.map((section) => (
            <Link key={section.id} href={section.route} className="pd-quick-link">
              <Settings aria-hidden="true" className="pd-quick-icon" />
              <span className="type-label-strong">
                {staffCopy.settings.sections[section.copyKey]}
              </span>
              <ArrowRight aria-hidden="true" className="pd-quick-arrow" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
