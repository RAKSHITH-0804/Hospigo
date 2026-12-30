import { Alert } from '@/components/ui/alert';
import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SettingsShell } from '@/components/settings/settings-shell';
import { IpdSetupScreen } from '@/components/ipd/ipd-setup';
import { IPD_API, type IpdSetup, type ProcedureList } from '@/lib/ipd/types';
import { PrintingSettings } from '@/components/print/printing-settings';
import { UhidStartCard } from '@/components/patients/uhid-start-card';
import { DoctorsList } from '@/components/settings/doctors-list';
import { OpdRulesForm } from '@/components/settings/opd-rules-form';
import { NumberSeriesScreen } from '@/components/settings/number-series-screen';
import { PaymentModesScreen } from '@/components/settings/payment-modes-screen';
import { PricesScreen } from '@/components/settings/prices-screen';
import { TestsScreen } from '@/components/settings/tests-screen';
import { PrintLibraryScreen } from '@/components/settings/print-library-screen';
import { PrintValuesScreen } from '@/components/settings/print-values-screen';
import { VitalsFieldsScreen } from '@/components/settings/vitals-fields-screen';
import { ImportsScreen } from '@/components/settings/imports-screen';
import { RegistrationFields } from '@/components/settings/registration-fields';
import { UhidFormatCard } from '@/components/settings/uhid-format-card';
import { LogoCard } from '@/components/images/logo-card';
import { CodeFormatCard } from '@/components/staff/code-format-card';
import { RolesManager } from '@/components/staff/roles-manager';
import { StaffAdmin } from '@/components/staff/staff-admin';
import { EmptyState } from '@/components/states/empty-state';
import { importScreenConfig } from '@/config/imports';
import { pharmacySettingsContent } from '@/components/pharmacy/settings/pharmacy-settings-content';
import { ConsumablesScreen } from '@/components/radiology/settings/consumables-screen';
import { ReportSendingScreen } from '@/components/radiology/settings/report-sending-screen';
import { ScansScreen } from '@/components/radiology/settings/scans-screen';
import { RADIOLOGY_PERMISSION } from '@/config/radiology-permissions';
import {
  API_RADIOLOGY_CONSUMABLES,
  API_RADIOLOGY_SCANS,
  API_RADIOLOGY_SETTINGS,
  type ConsumablesResponse,
  type RadiologySettings,
  type ScansResponse,
} from '@/lib/radiology/types';
import { sessionConfig } from '@/config/session';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';
import { importTypesFor } from '@/lib/imports/types';
import {
  findSettingsSection,
  isModuleGroup,
  mayOpenSection,
  openableSettingsSections,
  SETTINGS_BASE_ROUTE,
  SETTINGS_SECTION_REDIRECTS,
  visibleSettingsSections,
} from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { errorMessageFor } from '@/lib/patients/client';
import { API_UHID_START_NUMBER, fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import type { UhidStartNumberResponse } from '@/lib/patients/types';
import { API_DOCTOR_PROFILES, type DoctorsListResponse } from '@/lib/doctors/types';
import { API_LEAVE_REQUESTS_ADMIN, type AdminLeaveRequestsResponse } from '@/lib/leave/types';
import {
  API_PRINT_VALUES,
  API_PRINT_VALUES_MANAGE,
  type EffectivePrintValuesResponse,
  type PrintValuesManageResponse,
} from '@/lib/print-values/types';
import { API_BRANDING, type BrandingResponse } from '@/lib/images/types';
import { API_IMPORTS, type ImportListResponse } from '@/lib/imports/types';
import {
  API_NUMBER_SERIES,
  API_PAYMENT_MODES,
  API_VITALS_FIELDS,
  type PaymentModesResponse,
  type SeriesResponse,
  type VitalsFieldsResponse,
} from '@/lib/masters/types';
import { API_TESTS, type TestsResponse } from '@/lib/test-categories/types';
import { API_PRICES, PRICE_KINDS, type PriceKind, type PricesResponse } from '@/lib/prices/types';
import { API_OPD_RULES, API_PATIENT_FIELDS, API_UHID_FORMAT } from '@/lib/settings/paths';
import {
  API_ROLES,
  API_ROLES_CATALOG,
  API_ROLES_TEMPLATES,
  API_STAFF,
  API_STAFF_OPTIONS,
  type PermissionCatalog,
  type RolesListResponse,
  type RoleTemplates,
  type StaffCodeFormat,
  type StaffListResponse,
  type StaffOptions,
} from '@/lib/staff/types';
import type { OpdRules, PatientFieldsResponse, UhidFormatResponse } from '@/lib/settings/types';
import type { ChooserView } from '@/lib/indigo/library';
import { fetchLogoImageId } from '@/lib/print/server';
import {
  PRINT_API_PATH,
  type PrintPresetsResponse,
  type PrintTemplatesResponse,
} from '@/lib/print/types';

/** Sections that use the whole width of the screen (two blocks side by side). */
const WIDE_SECTIONS = [
  'printing',
  'print-values',
  'print-library',
  'patient-registration',
  'patient-numbers',
  'doctors',
  'staff',
  'roles',
  'prices',
  'upload-lists',
  'tests',
  'payment-modes',
  'vitals-fields',
  'bill-numbers',
  'pharmacy-profile',
  'pharmacy-numbering',
  'pharmacy-rules',
  'radiology-scans',
  'ipd-setup',
];

export const metadata: Metadata = { title: staffCopy.pageTitles.settings };

export default async function SettingsSectionPage({
  params,
  searchParams,
  area = 'settings',
}: {
  params: Promise<{ section: string }>;
  searchParams?: Promise<{ q?: string; kind?: string; page?: string }>;
  /** Administration (Staff, Roles, Doctors) uses this same page with its own menu. */
  area?: 'settings' | 'administration';
}) {
  // Settings need hospital.settings.read; Administration only the permission of its own section. A Pharmacy
  // set-up section needs its own permission only (a Pharmacy Admin has no right to the hospital settings).
  const session = await requireKind('HOSPITAL');
  const { section: sectionId } = await params;
  const mayReadHospital = session.permissions?.includes('hospital.settings.read') ?? false;
  const access = {
    canSwitchBranch: (session.hospitalWide ?? session.canSwitchBranch) === true,
    enabledModules: (session.enabledModules ?? []).map((m) => m.code),
  };
  const sections =
    area === 'settings'
      ? openableSettingsSections(session.permissions, access)
      : visibleSettingsSections(session.permissions, { ...access, area });
  const moved = SETTINGS_SECTION_REDIRECTS[sectionId];
  if (area === 'settings' && moved) {
    redirect(`${SETTINGS_BASE_ROUTE}/${moved}`);
  }
  const section = findSettingsSection(sectionId);
  if (
    area === 'settings' &&
    !mayReadHospital &&
    !isModuleGroup(section?.group) &&
    !section?.anyPermission
  ) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  // a section asked for in the wrong place goes to where it lives now (old bookmarks keep working)
  if (section && (section.area ?? 'settings') !== area) {
    redirect(section.route);
  }

  if (!section) {
    return (
      <SettingsShell sections={sections} area={area}>
        <EmptyState
          title={staffCopy.settings.notFoundTitle}
          description={staffCopy.settings.notFoundDescription}
        />
      </SettingsShell>
    );
  }
  // Per-section permission (each section lists its own); a Pharmacy section also needs the module on.
  if (!mayOpenSection(section, session.permissions) || !sections.some((s) => s.id === section.id)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }

  const canWrite = session.permissions?.includes('hospital.settings.write') ?? false;
  let content: ReactNode = null;
  if (section.group === 'pharmacy') {
    content = await pharmacySettingsContent(section.id, session.activeBranchId ?? '');
  }
  if (section.id === 'ipd-setup') {
    // the number series screen is for a hospital-wide Admin of a branch with OPD on: link only for them
    const mayOpenNumberSeries =
      (session.permissions?.includes('opd.settings.write') ?? false) &&
      (session.hospitalWide ?? session.canSwitchBranch) === true &&
      (session.enabledModules ?? []).some((m) => m.code === 'OPD');
    const [setup, procedures, series] = await Promise.all([
      fetchStaffOnServer<IpdSetup>(IPD_API.setup),
      fetchStaffOnServer<ProcedureList>(IPD_API.procedureItems),
      // the same list the number series screen reads; the API gives the IP row only to who may change it
      mayOpenNumberSeries ? fetchStaffOnServer<SeriesResponse>(API_NUMBER_SERIES) : null,
    ]);
    const ipSeries =
      series?.status === 'ok'
        ? (series.data.items.find((r) => r.series === 'IP_ADMISSION') ?? null)
        : null;
    content = (
      <IpdSetupScreen
        ipSeries={ipSeries}
        procedures={procedures.status === 'ok' ? procedures.data : null}
        initial={setup.status === 'ok' ? setup.data : null}
        initialErrorCode={setup.status === 'ok' ? null : serverErrorCode(setup)}
        numberSeriesHref={
          mayOpenNumberSeries && ipSeries ? `${SETTINGS_BASE_ROUTE}/bill-numbers` : null
        }
      />
    );
  }
  if (section.id === 'radiology-scans') {
    const scans = await fetchStaffOnServer<ScansResponse>(API_RADIOLOGY_SCANS);
    content = (
      <ScansScreen
        initial={scans.status === 'ok' ? scans.data : null}
        initialErrorCode={scans.status === 'ok' ? null : serverErrorCode(scans)}
        canWrite={session.permissions?.includes(RADIOLOGY_PERMISSION.catalogueWrite) ?? false}
        canUpload={session.permissions?.includes(RADIOLOGY_PERMISSION.import) ?? false}
      />
    );
  }
  if (section.id === 'radiology-consumables') {
    const items = await fetchStaffOnServer<ConsumablesResponse>(API_RADIOLOGY_CONSUMABLES);
    content = (
      <ConsumablesScreen
        initial={items.status === 'ok' ? items.data : null}
        initialErrorCode={items.status === 'ok' ? null : serverErrorCode(items)}
        canManage={session.permissions?.includes(RADIOLOGY_PERMISSION.settingsWrite) ?? false}
        canAdjust={session.permissions?.includes(RADIOLOGY_PERMISSION.stockAdjust) ?? false}
      />
    );
  }
  if (section.id === 'radiology-options') {
    const options = await fetchStaffOnServer<RadiologySettings>(API_RADIOLOGY_SETTINGS);
    content = (
      <ReportSendingScreen
        initial={options.status === 'ok' ? options.data : null}
        initialErrorCode={options.status === 'ok' ? null : serverErrorCode(options)}
      />
    );
  }
  if (section.id === 'print-library') {
    const view = await fetchStaffOnServer<ChooserView>('/print-library');
    content = (
      <PrintLibraryScreen
        view={view.status === 'ok' ? view.data : null}
        hospitalName={session.hospitalName?.trim() || staffCopy.brand}
      />
    );
  }
  if (section.id === 'patient-registration') {
    const fields = await fetchStaffOnServer<PatientFieldsResponse>(API_PATIENT_FIELDS);
    content = (
      <RegistrationFields
        canWrite={canWrite}
        initial={fields.status === 'ok' ? fields.data : null}
        initialErrorCode={fields.status === 'ok' ? null : serverErrorCode(fields)}
      />
    );
  }
  if (section.id === 'patient-numbers') {
    const [info, format] = await Promise.all([
      fetchStaffOnServer<UhidStartNumberResponse>(API_UHID_START_NUMBER),
      fetchStaffOnServer<UhidFormatResponse>(API_UHID_FORMAT),
    ]);
    content = (
      <div className="settings-columns settings-panels">
        <UhidFormatCard
          canWrite={canWrite}
          initial={format.status === 'ok' ? format.data : null}
          initialErrorCode={format.status === 'ok' ? null : serverErrorCode(format)}
        />
        <UhidStartCard
          canWrite={canWrite}
          initialInfo={info.status === 'ok' ? info.data : null}
          initialErrorCode={info.status === 'ok' ? null : serverErrorCode(info)}
        />
      </div>
    );
  }
  if (section.id === 'branding') {
    const branding = await fetchStaffOnServer<BrandingResponse>(API_BRANDING);
    content = (
      <LogoCard
        initial={branding.status === 'ok' ? branding.data : null}
        initialErrorCode={branding.status === 'ok' ? null : serverErrorCode(branding)}
      />
    );
  }
  if (section.id === 'staff') {
    const [list, options] = await Promise.all([
      fetchStaffOnServer<StaffListResponse>(API_STAFF),
      fetchStaffOnServer<StaffOptions>(API_STAFF_OPTIONS),
    ]);
    const firstError = list.status !== 'ok' ? list : options.status !== 'ok' ? options : null;
    const format = options.status === 'ok' ? options.data.codeFormat : null;
    content = (
      <div className="section-stack">
        <StaffAdmin
          initial={list.status === 'ok' ? list.data : null}
          options={options.status === 'ok' ? options.data : null}
          initialErrorCode={firstError ? serverErrorCode(firstError) : null}
        />
        <CodeFormatCard
          initial={format as StaffCodeFormat | null}
          initialErrorCode={null}
          canWrite={session.permissions?.includes('hospital.settings.write') ?? false}
        />
      </div>
    );
  }
  if (section.id === 'roles') {
    const [list, catalog, templates] = await Promise.all([
      fetchStaffOnServer<RolesListResponse>(API_ROLES),
      fetchStaffOnServer<PermissionCatalog>(API_ROLES_CATALOG),
      fetchStaffOnServer<RoleTemplates>(API_ROLES_TEMPLATES),
    ]);
    const firstError = list.status !== 'ok' ? list : catalog.status !== 'ok' ? catalog : null;
    content = (
      <RolesManager
        initial={list.status === 'ok' ? list.data : null}
        catalog={catalog.status === 'ok' ? catalog.data.items : null}
        templates={templates.status === 'ok' ? templates.data.items : []}
        initialErrorCode={firstError ? serverErrorCode(firstError) : null}
      />
    );
  }
  if (section.id === 'doctors') {
    const [doctors, leaveRequests] = await Promise.all([
      fetchStaffOnServer<DoctorsListResponse>(API_DOCTOR_PROFILES),
      fetchStaffOnServer<AdminLeaveRequestsResponse>(`${API_LEAVE_REQUESTS_ADMIN}?pageSize=1`),
    ]);
    content = (
      <DoctorsList
        initial={doctors.status === 'ok' ? doctors.data : null}
        initialErrorCode={doctors.status === 'ok' ? null : serverErrorCode(doctors)}
        pendingLeaveRequests={
          leaveRequests.status === 'ok' ? leaveRequests.data.pendingCount : null
        }
        activeBranchName={session.activeBranchName}
        filterToActiveBranch={(session.hospitalWide ?? session.canSwitchBranch) === true}
      />
    );
  }
  if (section.id === 'opd-rules') {
    const rules = await fetchStaffOnServer<OpdRules>(API_OPD_RULES);
    content =
      rules.status === 'ok' ? (
        <OpdRulesForm
          initial={rules.data}
          canWrite={session.permissions?.includes('opd.settings.write') ?? false}
        />
      ) : (
        <Alert tone="danger">{errorMessageFor(serverErrorCode(rules))}</Alert>
      );
  }
  if (section.id === 'prices') {
    // The Fees link of a doctor opens this list already searched (code) and filtered (doctor fees).
    const wanted = (await searchParams) ?? {};
    const startKind = (PRICE_KINDS as readonly string[]).includes(wanted.kind ?? '')
      ? (wanted.kind as PriceKind)
      : '';
    const startQ = (wanted.q ?? '').trim().slice(0, 64);
    const startQuery = new URLSearchParams();
    if (startKind) startQuery.set('kind', startKind);
    if (startQ) startQuery.set('q', startQ);
    // Doctor fees follow the active branch (fees stay per doctor; tests and the registration fee are hospital-wide).
    const activeBranchId = session.activeBranchId ?? null;
    if (activeBranchId) startQuery.set('branchId', activeBranchId);
    const startText = startQuery.toString();
    const prices = await fetchStaffOnServer<PricesResponse>(
      startText ? `${API_PRICES}?${startText}` : API_PRICES,
    );
    content = (
      <PricesScreen
        startQuery={{ q: startQ, kind: startKind }}
        branchId={activeBranchId}
        branchName={session.activeBranchName}
        initial={prices.status === 'ok' ? prices.data : null}
        initialErrorCode={prices.status === 'ok' ? null : serverErrorCode(prices)}
      />
    );
  }
  if (section.id === 'tests') {
    const tests = await fetchStaffOnServer<TestsResponse>(API_TESTS);
    content = (
      <TestsScreen
        initial={tests.status === 'ok' ? tests.data : null}
        initialErrorCode={tests.status === 'ok' ? null : serverErrorCode(tests)}
      />
    );
  }
  if (section.id === 'payment-modes') {
    const modes = await fetchStaffOnServer<PaymentModesResponse>(API_PAYMENT_MODES);
    content = (
      <PaymentModesScreen
        initial={modes.status === 'ok' ? modes.data : null}
        initialErrorCode={modes.status === 'ok' ? null : serverErrorCode(modes)}
      />
    );
  }
  if (section.id === 'bill-numbers') {
    const series = await fetchStaffOnServer<SeriesResponse>(API_NUMBER_SERIES);
    content = (
      <NumberSeriesScreen
        initial={series.status === 'ok' ? series.data : null}
        initialErrorCode={series.status === 'ok' ? null : serverErrorCode(series)}
      />
    );
  }
  if (section.id === 'vitals-fields') {
    const fields = await fetchStaffOnServer<VitalsFieldsResponse>(API_VITALS_FIELDS);
    content = (
      <VitalsFieldsScreen
        initial={fields.status === 'ok' ? fields.data : null}
        initialErrorCode={fields.status === 'ok' ? null : serverErrorCode(fields)}
      />
    );
  }
  if (section.id === 'print-values') {
    const values = await fetchStaffOnServer<PrintValuesManageResponse>(API_PRINT_VALUES_MANAGE);
    content = (
      <PrintValuesScreen
        initial={values.status === 'ok' ? values.data : null}
        initialErrorCode={values.status === 'ok' ? null : serverErrorCode(values)}
      />
    );
  }
  if (section.id === 'upload-lists') {
    const batches = await fetchStaffOnServer<ImportListResponse>(API_IMPORTS, {
      page: 1,
      pageSize: importScreenConfig.historyPageSize,
    });
    content = (
      <ImportsScreen
        initial={batches.status === 'ok' ? batches.data : null}
        initialErrorCode={batches.status === 'ok' ? null : serverErrorCode(batches)}
        allowPrices={session.permissions?.includes('opd.prices.write') ?? false}
        onlyTypes={importTypesFor(session.permissions)}
        openingStockHref={
          session.permissions?.includes(PHARMACY_PERMISSION.stockReceive)
            ? pharmacyTabHref('stock')
            : undefined
        }
      />
    );
  }
  if (section.id === 'printing') {
    const [templates, presets, logoImageId, extraValues] = await Promise.all([
      fetchStaffOnServer<PrintTemplatesResponse>(PRINT_API_PATH),
      fetchStaffOnServer<PrintPresetsResponse>(`${PRINT_API_PATH}/presets`),
      fetchLogoImageId(),
      fetchStaffOnServer<EffectivePrintValuesResponse>(API_PRINT_VALUES),
    ]);
    if (templates.status !== 'ok') {
      content = <Alert tone="danger">{errorMessageFor(serverErrorCode(templates))}</Alert>;
    } else if (presets.status !== 'ok') {
      content = <Alert tone="danger">{errorMessageFor(serverErrorCode(presets))}</Alert>;
    } else {
      content = (
        <PrintingSettings
          templates={templates.data.items}
          presets={presets.data.items}
          canWrite={session.permissions?.includes('print.templates.manage') ?? false}
          canChange={templates.data.canChange}
          extraValues={extraValues.status === 'ok' ? extraValues.data.items : []}
          hospitalName={session.hospitalName?.trim() || staffCopy.brand}
          logoImageId={logoImageId}
        />
      );
    }
  }
  return (
    <SettingsShell
      sections={sections}
      area={area}
      activeId={section.id}
      wide={WIDE_SECTIONS.includes(section.id)}
    >
      {content}
    </SettingsShell>
  );
}
