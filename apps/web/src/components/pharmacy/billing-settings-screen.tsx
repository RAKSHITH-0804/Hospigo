'use client';

import { useState } from 'react';
import { BillingCountersPanel } from '@/components/pharmacy/billing-counters-panel';
import { BillingLicencesPanel } from '@/components/pharmacy/billing-licences-panel';
import { BillingProfilePanel } from '@/components/pharmacy/billing-profile-panel';
import { BillingRulesPanel } from '@/components/pharmacy/billing-rules-panel';
import { SettingsHelp } from '@/components/settings/settings-help';
import { ErrorState } from '@/components/states/error-state';
import { staffCopy } from '@/config/staff-copy';
import type {
  BillingSettings,
  BusinessProfile,
  CounterRow,
  ProfileAnswer,
} from '@/lib/pharmacy/billing-types';

const copy = staffCopy.pharmacy.billing.settings;

/** The Billing settings tab: business profile and licences, the billing rules, the counters. */
export function BillingSettingsScreen({
  profile,
  settings,
  counters,
  activeBranchId,
}: {
  profile: ProfileAnswer | null;
  settings: BillingSettings | null;
  counters: CounterRow[] | null;
  activeBranchId: string;
}) {
  const start = profile?.branch ?? profile?.hospitalDefault ?? null;
  const [shown, setShown] = useState<BusinessProfile | null>(start);
  if (!profile || !settings) {
    return <ErrorState message={copy.loadError} onRetry={() => window.location.reload()} />;
  }
  return (
    <div className="section-stack">
      <div>
        <h2 className="type-section-title">{copy.title}</h2>
        <p className="type-small text-muted-foreground">{copy.description}</p>
      </div>
      <BillingProfilePanel initial={profile} activeBranchId={activeBranchId} onProfile={setShown} />
      <BillingLicencesPanel profile={shown} />
      <BillingRulesPanel initial={settings} />
      {counters ? <BillingCountersPanel initial={counters} /> : null}
      <SettingsHelp pageId="pharmacy-billing-settings" page={copy.help} />
    </div>
  );
}
