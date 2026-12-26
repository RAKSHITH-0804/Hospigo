import {
  CreditCard,
  Pill,
  Printer,
  ScanLine,
  Settings,
  Stethoscope,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/page-header';
import type { SettingsCategory, SettingsCategoryId } from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';

const ICONS: Record<SettingsCategoryId, LucideIcon> = {
  general: Settings,
  clinical: Stethoscope,
  billing: CreditCard,
  printing: Printer,
  pharmacy: Pill,
  radiology: ScanLine,
};

const copy = staffCopy.settings;

/** The category hub: each card opens the first page of its category. */
export function SettingsHub({ categories }: { categories: readonly SettingsCategory[] }) {
  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <PageHeader title={copy.title} description={copy.hubDescription} />
      <nav aria-label={copy.hubAria} className="form-card settings-hub">
        {categories.map(({ id, sections }) => {
          const Icon = ICONS[id];
          return (
            <Link key={id} href={sections[0]!.route} className="settings-hub-card" data-tone={id}>
              <span className="settings-hub-icon" aria-hidden="true">
                <Icon />
              </span>
              <span className="settings-hub-text">
                <strong>{copy.categories[id]}</strong>
                <small>
                  {sections.length === 1
                    ? copy.countOne
                    : copy.countMany.replace('{count}', String(sections.length))}
                </small>
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
