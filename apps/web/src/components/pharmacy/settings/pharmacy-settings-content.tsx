import type { ReactNode } from 'react';
import { BillingLicencesPanel } from '@/components/pharmacy/billing-licences-panel';
import { BillingProfilePanel } from '@/components/pharmacy/billing-profile-panel';
import { BillingRulesPanel } from '@/components/pharmacy/billing-rules-panel';
import { ExpiryDaysSettings, RxDaysSettings } from '@/components/pharmacy/settings/day-settings';
import { OrderSettings } from '@/components/pharmacy/settings/order-settings';
import { SettingsHelp } from '@/components/settings/settings-help';
import { Alert } from '@/components/ui/alert';
import { staffCopy } from '@/config/staff-copy';
import { fetchStaffOnServer } from '@/lib/patients/server';
import { apiPath } from '@/lib/pharmacy/billing-api';
import type { BillingSettings, ProfileAnswer } from '@/lib/pharmacy/billing-types';

const copy = staffCopy.pharmacy.billing.settings;

type StockSettingsAnswer = { expiringSoonDays: number; prescriptionValidDays: number };

/**
 * What each page of Settings > Pharmacy shows. The first values are read on the server (so the page paints with data).
 * Every panel is the same one the working pages showed before; only the place changed. The API still decides every
 * save (pharmacy.settings.write).
 */
export async function pharmacySettingsContent(
  sectionId: string,
  activeBranchId: string,
): Promise<ReactNode> {
  if (
    sectionId === 'pharmacy-profile' ||
    sectionId === 'pharmacy-numbering' ||
    sectionId === 'pharmacy-licences'
  ) {
    const profile = await fetchStaffOnServer<ProfileAnswer>(apiPath('profile'));
    if (profile.status !== 'ok') {
      return <Alert tone="danger">{copy.loadError}</Alert>;
    }
    if (sectionId === 'pharmacy-licences') {
      return <BillingLicencesPanel profile={profile.data.branch ?? profile.data.hospitalDefault} />;
    }
    return (
      <BillingProfilePanel
        initial={profile.data}
        activeBranchId={activeBranchId}
        part={sectionId === 'pharmacy-numbering' ? 'numbering' : 'profile'}
      />
    );
  }
  if (sectionId === 'pharmacy-rules') {
    const rules = await fetchStaffOnServer<BillingSettings>(apiPath('billing-settings'));
    if (rules.status !== 'ok') {
      return <Alert tone="danger">{copy.loadError}</Alert>;
    }
    return (
      <div className="section-stack">
        <BillingRulesPanel initial={rules.data} />
        <SettingsHelp pageId="pharmacy-billing-settings" page={copy.help} />
      </div>
    );
  }
  if (sectionId === 'pharmacy-prescriptions' || sectionId === 'pharmacy-stock') {
    const settings = await fetchStaffOnServer<StockSettingsAnswer>(apiPath('stock/settings'));
    if (settings.status !== 'ok') {
      return <Alert tone="danger">{copy.loadError}</Alert>;
    }
    return sectionId === 'pharmacy-prescriptions' ? (
      <RxDaysSettings initial={settings.data.prescriptionValidDays} />
    ) : (
      <ExpiryDaysSettings initial={settings.data.expiringSoonDays} />
    );
  }
  if (sectionId === 'pharmacy-orders') {
    return <OrderSettings />;
  }
  return null;
}
