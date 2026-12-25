import { WorkspaceEyebrow } from '@/components/ui/workspace-eyebrow';
import { BILLING_MODULE } from '@/config/billing';
import { firstSectionRoute, SETTINGS_BASE_ROUTE } from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';
import { hospitalHour } from '@/lib/format-datetime';

const copy = staffCopy.dashboard;

type QuickLink = {
  id: keyof typeof copy.links;
  href: string;
  permission: string;
  /** The module that must be on for the branch. */
  module?: string;
};

/** Everything a person can start from the dashboard, in this order. Each one needs its permission. */
const LINKS: readonly QuickLink[] = [
  { id: 'register', href: '/app/patients/new', permission: 'patients.registry.write' },
  { id: 'patients', href: '/app/patients', permission: 'patients.registry.read' },
  { id: 'queue', href: '/app/opd', permission: 'opd.queue.read' },
  { id: 'refunds', href: '/app/billing/refunds', permission: 'opd.refunds.approve' },
  { id: 'tests', href: '/app/opd/tests', permission: 'opd.investigations.bill' },
  {
    id: 'report',
    href: '/app/billing/collection',
    permission: 'opd.reports.read',
    module: BILLING_MODULE,
  },
  { id: 'settings', href: SETTINGS_BASE_ROUTE, permission: 'hospital.settings.read' },
  { id: 'profile', href: '/app/profile', permission: 'opd.doctors.own' },
];

/**
 * The links the person may use (no sample numbers: only real places to go). A link of a module shows only where
 * that module is on.
 */
export function quickLinksFor(
  permissions: readonly string[] | undefined,
  enabledModules?: readonly string[],
): QuickLink[] {
  return LINKS.filter(
    (l) =>
      permissions?.includes(l.permission) &&
      (!l.module || (enabledModules ?? []).includes(l.module)),
  ).map((l) =>
    // Settings has no landing page: the link opens the first section the person may use
    l.id === 'settings'
      ? { ...l, href: firstSectionRoute(permissions, { area: 'settings' }) ?? l.href }
      : l,
  );
}

/** Good morning, afternoon or evening, by the hour in the hospital time zone. */
export function greetingFor(name: string, now: Date = new Date()): string {
  const hour = hospitalHour(now);
  const text =
    hour < 12 ? copy.greetingMorning : hour < 17 ? copy.greetingAfternoon : copy.greetingEvening;
  return text.replace('{name}', name);
}

export function QuickLinks({
  displayName,
  branchName,
  hospitalName,
}: {
  displayName: string;
  branchName: string;
  hospitalName: string;
}) {
  return (
    <section className="section-stack" aria-label={copy.title}>
      <div className="page-hero">
        <div className="flex flex-col gap-[var(--space-2)]">
          <WorkspaceEyebrow />
          <h1 className="type-title">{greetingFor(displayName)}</h1>
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <span className="hero-chip">{branchName}</span>
            <span className="hero-chip">{hospitalName}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
