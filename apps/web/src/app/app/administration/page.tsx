import { ArrowRight, Settings } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { sessionConfig } from '@/config/session';
import { visibleSettingsSections } from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';

export const metadata: Metadata = { title: staffCopy.administration.title };

/** /app/administration is the section chooser: a link to every section (staff, roles, doctors) the person may open. */
export default async function AdministrationIndexPage() {
  const session = await requireKind('HOSPITAL');
  const sections = visibleSettingsSections(session.permissions, {
    canSwitchBranch: (session.hospitalWide ?? session.canSwitchBranch) === true,
    area: 'administration',
  });
  if (sections.length === 0) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={staffCopy.administration.title}
        description={staffCopy.administration.description}
      />
      <section className="pd-card" aria-labelledby="admin-choose-title" data-testid="admin-choose">
        <h2 id="admin-choose-title" className="type-section-title">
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
