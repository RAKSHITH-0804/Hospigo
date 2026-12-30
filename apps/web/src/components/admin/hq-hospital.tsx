'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { BranchesPanel } from '@/components/admin/branches-panel';
import { StarterButton } from '@/components/admin/starter-button';
import { WhatsappSenderBlock } from '@/components/admin/whatsapp-sender-block';
import { ModulesMatrix } from '@/components/admin/modules-matrix';
import { OneTimePassword } from '@/components/admin/one-time-password';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { DataTable } from '@/components/ui/data-table';
import { Button, buttonVariants } from '@/components/ui/button';
import { InputField, SelectField } from '@/components/ui/field';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { DetailsList, Workspace } from '@/components/ui/workspace';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import {
  activateDesign,
  createSuperAdmin,
  resetSuperAdmin,
  setHospitalLogo,
} from '@/lib/indigo/client';
import type { LibraryOverview } from '@/lib/indigo/library';
import type {
  HqActivePrint,
  HqCounts,
  HqSuperAdmin,
  IndigoHospitalRow,
  IndigoOverview,
} from '@/lib/indigo/types';
import { fill } from '@/lib/opd/clinical-format';
import { HospitalTermsTable } from '@/components/admin/hospital-terms-table';
import { HqDataUpload } from '@/components/admin/hq-data-upload';
import { HqSection } from '@/components/admin/hq-section';
import { statusEntry } from '@/lib/status/status-map';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';
import { cn } from '@/lib/utils';

const copy = staffCopy.admin.hq;
const consoleCopy = staffCopy.admin.console;
const TABS = ['overview', 'branches', 'modules', 'print', 'terms', 'upload', 'users'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = {
  overview: copy.tabOverview,
  branches: copy.tabBranches,
  modules: copy.tabModules,
  print: copy.tabPrint,
  terms: copy.tabTerms,
  upload: copy.tabUpload,
  users: copy.tabSuperAdmin,
};

/** The hospital's facts (with the counts HQ may see) beside its modules and branches. */
function Overview({
  hospital,
  catalog,
  counts,
  onOpen,
}: {
  hospital: IndigoHospitalRow;
  catalog: IndigoOverview['moduleCatalog'];
  counts: HqCounts | null;
  onOpen: (tab: Tab) => void;
}) {
  const rows = [
    { label: copy.colCode, value: hospital.code },
    { label: copy.colName, value: hospital.name },
    { label: copy.tabBranches, value: hospital.branches.length },
    {
      label: copy.colStatus,
      value: statusEntry('hospital', hospital.status)?.label ?? hospital.status,
    },
    ...(counts
      ? [
          { label: copy.visitsToday, value: counts.visitsToday },
          { label: copy.visits7d, value: counts.visits7d },
          { label: copy.visits30d, value: counts.visits30d },
          { label: copy.activeUsers, value: counts.activeUsers30d },
          {
            label: copy.lastActivity,
            value: counts.lastActivity ? formatDateTime(counts.lastActivity) : copy.noActivity,
          },
        ]
      : []),
  ];
  return (
    <Workspace layout="details">
      <Panel title={copy.tabOverview}>
        <DetailsList rows={rows} />
        <p className="type-small text-muted-foreground hq-panel-note">{copy.countsHint}</p>
      </Panel>
      <Panel title={consoleCopy.modulesHeading}>
        <div className="hq-chips">
          {hospital.modules.map((code) => (
            <Badge key={code} variant="info">
              {catalog.find((m) => m.code === code)?.name ?? code}
            </Badge>
          ))}
        </div>
        <div className="hq-panel-actions">
          <Button type="button" variant="outline" onClick={() => onOpen('modules')}>
            {copy.tabModules}
          </Button>
          <Button type="button" variant="outline" onClick={() => onOpen('branches')}>
            {copy.tabBranches}
          </Button>
        </div>
      </Panel>
    </Workspace>
  );
}

function PrintTab({
  hospital,
  library,
  active,
  canPrint,
}: {
  hospital: IndigoHospitalRow;
  library: LibraryOverview | null;
  active: HqActivePrint | null;
  canPrint: boolean;
}) {
  const docTypes = Object.keys(staffCopy.library.docTypes);
  const labels = staffCopy.library.docTypes as Record<string, string>;
  const [choice, setChoice] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      docTypes.map((d) => [
        d,
        active?.designs.find((x) => x.docType === d && x.branchId === null)?.libraryTemplateId ??
          '',
      ]),
    ),
  );
  const [logoId, setLogoId] = useState('');
  const [hasLogo, setHasLogo] = useState(active?.hasLogo ?? false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  if (!library || !active) {
    return <p className="type-small text-muted-foreground">{consoleCopy.ownerOnly}</p>;
  }

  async function apply(docType: string) {
    const templateId = choice[docType];
    if (!templateId) {
      return;
    }
    setBusy(true);
    setNotice(null);
    const result = await activateDesign(hospital.id, { templateId });
    setBusy(false);
    setNotice(
      result.ok
        ? { ok: true, text: copy.printApplied }
        : {
            ok: false,
            text: result.code === 'INDIGO_CONFLICT' ? copy.printNeedsAdmin : copy.superAdminFailed,
          },
    );
  }

  async function applyLogo() {
    if (!logoId) {
      return;
    }
    setBusy(true);
    setNotice(null);
    const result = await setHospitalLogo(hospital.id, logoId);
    setBusy(false);
    if (result.ok) {
      setHasLogo(true);
    }
    setNotice(
      result.ok
        ? { ok: true, text: copy.printApplied }
        : {
            ok: false,
            text: result.code === 'INDIGO_CONFLICT' ? copy.printNeedsAdmin : copy.superAdminFailed,
          },
    );
  }

  return (
    <HqSection title={copy.tabPrint} description={copy.printHint}>
      <div className="hq-print-grid">
        {docTypes.map((docType) => {
          const options = library.templates.filter((t) => t.docType === docType && !t.retired);
          return (
            <div key={docType} className="hq-print-cell">
              <SelectField
                label={`${labels[docType] ?? docType} · ${copy.printWhole}`}
                value={choice[docType] ?? ''}
                disabled={busy || !canPrint || options.length === 0}
                onChange={(e) => setChoice((c) => ({ ...c, [docType]: e.target.value }))}
              >
                <option value="">{options.length === 0 ? copy.printNone : '-'}</option>
                {options.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </SelectField>
              <div className="flex flex-wrap items-center gap-[var(--space-2)]">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !canPrint || !choice[docType]}
                  onClick={() => void apply(docType)}
                >
                  {copy.printApply}
                </Button>
                {choice[docType] ? (
                  <Link href={`/admin/library/${choice[docType]}`} className="type-small underline">
                    {copy.designerLink}
                  </Link>
                ) : null}
              </div>
            </div>
          );
        })}
        <div className="hq-print-cell">
          <SelectField
            label={copy.printLogo}
            value={logoId}
            disabled={busy || !canPrint || library.logos.length === 0}
            onChange={(e) => setLogoId(e.target.value)}
          >
            <option value="">{library.logos.length === 0 ? copy.printNone : '-'}</option>
            {library.logos.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </SelectField>
          <p className="type-small text-muted-foreground">
            {hasLogo ? copy.printHasLogo : copy.printNoLogo}
          </p>
          <div>
            <Button
              type="button"
              variant="outline"
              disabled={busy || !canPrint || !logoId}
              onClick={() => void applyLogo()}
            >
              {copy.printSetLogo}
            </Button>
          </div>
        </div>
      </div>
      {notice ? (
        <p role={notice.ok ? 'status' : 'alert'} className="type-small">
          {notice.text}
        </p>
      ) : null}
    </HqSection>
  );
}

function SuperAdminTab({
  hospital,
  admins,
  canReset,
}: {
  hospital: IndigoHospitalRow;
  admins: HqSuperAdmin[] | null;
  canReset: boolean;
}) {
  const [list] = useState(admins ?? []);
  // the form that makes the first Super Admin shows only while the hospital has none (an Admin alone does not count)
  const hasSuperAdmin = list.some((user) => user.role === 'SUPER_ADMIN');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);

  async function reset(user: HqSuperAdmin) {
    setBusy(true);
    setMessage(null);
    setSecret(null);
    const result = await resetSuperAdmin(hospital.id, user.id);
    setBusy(false);
    if (result.ok) {
      setSecret({ email: user.email, password: result.data.temporaryPassword });
    } else {
      setMessage({ ok: false, text: copy.superAdminFailed });
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    setSecret(null);
    const result = await createSuperAdmin(hospital.id, { name: name.trim(), email: email.trim() });
    setBusy(false);
    if (result.ok) {
      setSecret({ email: result.data.email, password: result.data.temporaryPassword });
    } else {
      setMessage({ ok: false, text: copy.superAdminFailed });
    }
  }

  return (
    <HqSection title={copy.tabSuperAdmin} description={copy.superAdminHint}>
      {!hasSuperAdmin ? (
        <>
          <p className="type-label">{copy.superAdminNone}</p>
          {canReset ? (
            <form
              className="grid gap-[var(--space-3)] md:grid-cols-3"
              onSubmit={(event) => void create(event)}
              noValidate
            >
              <InputField
                label={copy.superAdminName}
                value={name}
                disabled={busy}
                onChange={(e) => setName(e.target.value)}
              />
              <InputField
                label={copy.superAdminEmail}
                type="email"
                value={email}
                disabled={busy}
                onChange={(e) => setEmail(e.target.value)}
              />
              <div className="flex items-end">
                <Button type="submit" disabled={busy}>
                  {copy.superAdminCreate}
                </Button>
              </div>
            </form>
          ) : null}
        </>
      ) : null}
      {list.length > 0 ? (
        <DataTable<HqSuperAdmin>
          stacksBelow="medium"
          caption={staffCopy.hqUi.users.caption}
          rows={list}
          columns={[
            {
              // name and login share one column so the table (and the reset button) fits a tablet
              id: 'name',
              header: `${staffCopy.hqUi.users.colName} / ${staffCopy.hqUi.users.colLogin}`,
              cell: (user) => (
                <div className="flex flex-col">
                  <span className="font-semibold">{user.displayName}</span>
                  <span className="type-small text-muted-foreground">{user.email}</span>
                </div>
              ),
            },
            {
              id: 'role',
              header: staffCopy.hqUi.users.colRole,
              cell: (user) => (
                <Badge variant={user.role === 'SUPER_ADMIN' ? 'info' : 'neutral'}>
                  {user.role === 'SUPER_ADMIN'
                    ? staffCopy.hqUi.users.roleSuperAdmin
                    : staffCopy.hqUi.users.roleAdmin}
                </Badge>
              ),
            },
            {
              id: 'status',
              header: staffCopy.hqUi.users.colStatus,
              cell: (user) => (
                <Badge variant={user.isActive ? 'success' : 'neutral'}>
                  {user.isActive ? staffCopy.hqUi.users.active : staffCopy.hqUi.users.inactive}
                </Badge>
              ),
            },
            {
              id: 'last',
              labelOnPhone: true,
              header: staffCopy.hqUi.users.colLastSignIn,
              cell: (user) =>
                user.lastLoginAt ? formatDateTime(user.lastLoginAt) : copy.neverSignedIn,
              hideOnPhone: true,
              nowrap: true,
            },
            {
              id: 'action',
              header: '',
              cell: (user) =>
                canReset && user.role === 'SUPER_ADMIN' ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void reset(user)}
                  >
                    {copy.superAdminReset}
                  </Button>
                ) : null,
            },
          ]}
        />
      ) : null}
      {secret ? <OneTimePassword email={secret.email} password={secret.password} /> : null}
      {message ? <Alert tone={message.ok ? 'success' : 'danger'}>{message.text}</Alert> : null}
    </HqSection>
  );
}

/** The tab named in the address (?tab=modules), or the first tab. */
function tabFromSearch(search: string): Tab {
  const raw = new URLSearchParams(search).get('tab');
  // the old address ?tab=superAdmin opens the Users tab
  const value = raw === 'superAdmin' ? 'users' : raw;
  return (TABS as readonly string[]).includes(value ?? '') ? (value as Tab) : 'overview';
}

/**
 * One page per hospital for HQ (Phase 2.2): counts, branches, modules, print design and logo,
 * terminology and the Super Admin. HQ never enters the hospital; every button talks to an HQ route
 * and the API checks the tick-box permission and the hospital assignment again. The open tab is in the
 * address (?tab=...), so the Back button and a shared link open the same tab.
 */
export function HqHospital({
  hospital,
  overview,
  counts,
  library,
  active,
  superAdmins,
  initialTab = 'overview',
}: {
  hospital: IndigoHospitalRow;
  overview: IndigoOverview;
  counts: HqCounts | null;
  library: LibraryOverview | null;
  active: HqActivePrint | null;
  superAdmins: HqSuperAdmin[] | null;
  initialTab?: string;
}) {
  const [live, setLive] = useState(hospital);
  const [tab, setTab] = useState<Tab>(tabFromSearch(`?tab=${initialTab}`));
  const [dirty, setDirty] = useState(false);
  const { guard, dialog } = useUnsavedGuard(dirty);
  const can = (permission: string) => (overview.permissions ?? []).includes(permission);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('tab') === 'superAdmin') {
      window.history.replaceState(null, '', '?tab=users');
    }
  }, []);

  useEffect(() => {
    const onPop = () => setTab(tabFromSearch(window.location.search));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function openTab(next: Tab) {
    if (next === tab) {
      return;
    }
    guard(() => {
      setDirty(false);
      setTab(next);
      window.history.pushState(null, '', `?tab=${next}`);
    });
  }

  const panel = (value: Tab, children: ReactNode) => (
    <TabPanel idBase="hq" when={value} value={tab}>
      {children}
    </TabPanel>
  );

  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        className="admin-crumb-head"
        title={live.name}
        description={`${live.code} · ${fill(consoleCopy.status, {
          status: statusEntry('hospital', live.status)?.label ?? live.status,
        })}`}
        breadcrumbs={[
          { label: staffCopy.hqUi.home.hospitalsHeading, href: '/admin' },
          { label: live.name },
        ]}
        actions={
          <Link
            href="/admin"
            className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            {copy.back}
          </Link>
        }
      />
      <Tabs
        idBase="hq"
        value={tab}
        onChange={(value) => openTab(value as Tab)}
        items={TABS.map((t) => ({ value: t, label: TAB_LABEL[t] }))}
      />
      {panel(
        'overview',
        <Overview
          hospital={live}
          catalog={overview.moduleCatalog}
          counts={counts}
          onOpen={openTab}
        />,
      )}
      {panel(
        'branches',
        <BranchesPanel
          hospital={live}
          catalog={overview.moduleCatalog}
          canEdit={can('hq.branches')}
          canStarter={can('hq.onboard')}
          onBranchesChange={(rows) => setLive((h) => ({ ...h, branches: rows }))}
          onOpenModules={() => openTab('modules')}
        />,
      )}
      {panel(
        'modules',
        <div className="flex flex-col gap-[var(--sp-3)]">
          <ModulesMatrix
            hospital={live}
            catalog={overview.moduleCatalog}
            canEdit={can('hq.modules')}
            onDirtyChange={setDirty}
            onSaved={(state) =>
              setLive((h) => ({
                ...h,
                modules: state.held,
                branches: h.branches.map((b) => ({
                  ...b,
                  modules: state.cells[b.id] ?? b.modules,
                })),
              }))
            }
          />
          {can('hq.modules') ? (
            <div className="hq-module-blocks">
              {can('hq.onboard') ? <StarterButton hospitalId={live.id} /> : null}
              <WhatsappSenderBlock hospitalId={live.id} />
            </div>
          ) : null}
        </div>,
      )}
      {panel(
        'print',
        <PrintTab hospital={live} library={library} active={active} canPrint={can('hq.print')} />,
      )}
      {panel('terms', <HospitalTermsTable hospitalId={live.id} canRead={can('hq.terminology')} />)}
      {panel('upload', <HqDataUpload hospitalId={live.id} canUpload={can('hq.upload')} />)}
      {panel(
        'users',
        <SuperAdminTab
          hospital={live}
          admins={superAdmins}
          canReset={can('hq.superadmin.reset')}
        />,
      )}
      {dialog}
    </div>
  );
}
