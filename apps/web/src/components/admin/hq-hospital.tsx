'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  BranchModuleSwitches,
  ModuleSwitches,
  StarterButton,
} from '@/components/admin/indigo-hospitals';
import { Button } from '@/components/ui/button';
import { InputField, SelectField } from '@/components/ui/field';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import {
  activateDesign,
  createHospitalBranch,
  createSuperAdmin,
  resetSuperAdmin,
  setHospitalLogo,
  updateHospitalBranch,
} from '@/lib/indigo/client';
import { indigoErrorMessage } from '@/lib/indigo/errors';
import type { LibraryOverview } from '@/lib/indigo/library';
import type {
  HqActivePrint,
  HqCounts,
  HqSuperAdmin,
  IndigoBranch,
  IndigoHospitalRow,
  IndigoOverview,
} from '@/lib/indigo/types';
import { fill } from '@/lib/opd/clinical-format';

const copy = staffCopy.admin.hq;
const consoleCopy = staffCopy.admin.console;
const TABS = ['overview', 'branches', 'modules', 'print', 'terms', 'superAdmin'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = {
  overview: copy.tabOverview,
  branches: copy.tabBranches,
  modules: copy.tabModules,
  print: copy.tabPrint,
  terms: copy.tabTerms,
  superAdmin: copy.tabSuperAdmin,
};

function BranchesTab({
  hospital,
  catalog,
  canEdit,
  canStarter,
}: {
  hospital: IndigoHospitalRow;
  catalog: IndigoOverview['moduleCatalog'];
  canEdit: boolean;
  canStarter: boolean;
}) {
  const [rows, setRows] = useState<IndigoBranch[]>(hospital.branches);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editAccess, setEditAccess] = useState('');
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({
    code: '',
    name: '',
    accessCode: '',
    moduleCodes: [...hospital.modules],
  });

  const held = catalog.filter((m) => hospital.modules.includes(m.code));

  async function saveEdit(branchId: string) {
    setBusy(true);
    setMessage(null);
    const result = await updateHospitalBranch(hospital.id, branchId, {
      name: editName.trim(),
      accessCode: editAccess.trim(),
    });
    setBusy(false);
    if (!result.ok) {
      setMessage({ ok: false, text: indigoErrorMessage(result) });
      return;
    }
    setRows((current) =>
      current.map((b) =>
        b.id === branchId
          ? { ...b, name: result.data.name, accessCode: result.data.accessCode }
          : b,
      ),
    );
    setEditingId(null);
    setMessage({ ok: true, text: consoleCopy.branchUpdated });
  }

  async function setActive(branch: IndigoBranch, isActive: boolean) {
    setBusy(true);
    setMessage(null);
    const result = await updateHospitalBranch(hospital.id, branch.id, { isActive });
    setBusy(false);
    if (!result.ok) {
      setMessage({ ok: false, text: indigoErrorMessage(result) });
      return;
    }
    setRows((current) =>
      current.map((b) => (b.id === branch.id ? { ...b, isActive: result.data.isActive } : b)),
    );
    setMessage({ ok: true, text: consoleCopy.branchUpdated });
  }

  async function addBranch(event: FormEvent) {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setMessage(null);
    const result = await createHospitalBranch(hospital.id, {
      code: draft.code.trim(),
      name: draft.name.trim(),
      accessCode: draft.accessCode.trim(),
      moduleCodes: draft.moduleCodes,
    });
    setBusy(false);
    if (!result.ok) {
      setMessage({ ok: false, text: indigoErrorMessage(result) });
      return;
    }
    setRows((current) => [
      ...current,
      {
        id: result.data.id,
        code: result.data.code,
        name: result.data.name,
        isMain: result.data.isMain,
        isActive: result.data.isActive,
        accessCode: result.data.accessCode,
        modules: result.data.modules,
      },
    ]);
    setAdding(false);
    setDraft({ code: '', name: '', accessCode: '', moduleCodes: [...hospital.modules] });
    setMessage({ ok: true, text: consoleCopy.branchAdded });
  }

  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <div className="overflow-x-auto">
        <table className="w-full type-small">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="pr-[var(--space-2)]">{consoleCopy.branchTableName}</th>
              <th className="pr-[var(--space-2)]">{consoleCopy.branchTableCode}</th>
              <th className="pr-[var(--space-2)]">{consoleCopy.branchTableAccess}</th>
              <th className="pr-[var(--space-2)]">{consoleCopy.branchTableMain}</th>
              <th className="pr-[var(--space-2)]">{consoleCopy.branchTableStatus}</th>
              <th className="pr-[var(--space-2)]">{consoleCopy.branchTableModules}</th>
              {canEdit ? <th>{consoleCopy.branchTableActions}</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((branch) => (
              <tr key={branch.id} className="border-t border-border">
                <td className="py-[var(--space-1)] pr-[var(--space-2)]">
                  {editingId === branch.id ? (
                    <InputField
                      label={consoleCopy.branchName}
                      value={editName}
                      disabled={busy}
                      onChange={(e) => setEditName(e.target.value)}
                    />
                  ) : (
                    branch.name
                  )}
                </td>
                <td className="pr-[var(--space-2)]">{branch.code}</td>
                <td className="pr-[var(--space-2)]">
                  {editingId === branch.id ? (
                    <InputField
                      label={consoleCopy.branchAccessCode}
                      value={editAccess}
                      disabled={busy}
                      onChange={(e) => setEditAccess(e.target.value)}
                    />
                  ) : (
                    (branch.accessCode ?? '—')
                  )}
                </td>
                <td className="pr-[var(--space-2)]">
                  {branch.isMain ? consoleCopy.branchYes : consoleCopy.branchNo}
                </td>
                <td className="pr-[var(--space-2)]">
                  {branch.isActive ? consoleCopy.branchStatusOn : consoleCopy.branchStatusOff}
                </td>
                <td className="pr-[var(--space-2)]">{branch.modules.join(', ')}</td>
                {canEdit ? (
                  <td>
                    <div className="flex flex-wrap gap-[var(--space-1)]">
                      {editingId === branch.id ? (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void saveEdit(branch.id)}
                          >
                            {busy ? consoleCopy.branchSaving : consoleCopy.branchSave}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busy}
                            onClick={() => setEditingId(null)}
                          >
                            {consoleCopy.branchCancel}
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            setEditingId(branch.id);
                            setEditName(branch.name);
                            setEditAccess(branch.accessCode ?? '');
                          }}
                        >
                          {consoleCopy.branchEdit}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void setActive(branch, !branch.isActive)}
                      >
                        {branch.isActive ? consoleCopy.branchSwitchOff : consoleCopy.branchSwitchOn}
                      </Button>
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit ? (
        adding ? (
          <form
            className="consult-card flex flex-col gap-[var(--space-2)]"
            onSubmit={(e) => void addBranch(e)}
          >
            <p className="type-small text-muted-foreground">{consoleCopy.branchAddHint}</p>
            <div className="grid gap-[var(--space-2)] md:grid-cols-3">
              <InputField
                label={consoleCopy.branchCode}
                value={draft.code}
                disabled={busy}
                onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value.toUpperCase() }))}
              />
              <InputField
                label={consoleCopy.branchName}
                value={draft.name}
                disabled={busy}
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              />
              <InputField
                label={consoleCopy.branchAccessCode}
                value={draft.accessCode}
                disabled={busy}
                onChange={(e) => setDraft((d) => ({ ...d, accessCode: e.target.value }))}
              />
            </div>
            <p className="type-small font-medium">{consoleCopy.branchModulesHint}</p>
            <div className="flex flex-wrap gap-[var(--space-3)]">
              {held.map((module) => (
                <label
                  key={module.code}
                  className="flex items-center gap-[var(--space-1)] type-small"
                >
                  <input
                    type="checkbox"
                    checked={draft.moduleCodes.includes(module.code)}
                    disabled={busy || module.code === 'OPD'}
                    onChange={(event) =>
                      setDraft((d) => ({
                        ...d,
                        moduleCodes: event.target.checked
                          ? [...d.moduleCodes, module.code]
                          : d.moduleCodes.filter((c) => c !== module.code),
                      }))
                    }
                  />
                  {module.name}
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-[var(--space-2)]">
              <Button type="submit" disabled={busy}>
                {busy ? consoleCopy.branchSaving : consoleCopy.branchAdd}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setAdding(false)}
              >
                {consoleCopy.branchCancel}
              </Button>
            </div>
          </form>
        ) : (
          <Button type="button" variant="outline" onClick={() => setAdding(true)}>
            {consoleCopy.branchAdd}
          </Button>
        )
      ) : null}
      {canStarter ? <StarterButton hospitalId={hospital.id} /> : null}
      {message ? (
        <p role={message.ok ? 'status' : 'alert'} className="type-small">
          {message.text}
        </p>
      ) : null}
    </div>
  );
}

function Overview({ counts }: { counts: HqCounts | null }) {
  if (!counts) {
    return <p className="type-small text-muted-foreground">{copy.countsHint}</p>;
  }
  const cells: Array<[string, string | number]> = [
    [copy.visitsToday, counts.visitsToday],
    [copy.visits7d, counts.visits7d],
    [copy.visits30d, counts.visits30d],
    [copy.activeUsers, counts.activeUsers30d],
    [
      copy.lastActivity,
      counts.lastActivity ? formatDateTime(counts.lastActivity) : copy.noActivity,
    ],
  ];
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <div className="stat-grid">
        {cells.map(([label, value]) => (
          <div key={label} className="consult-card">
            <p className="type-small text-muted-foreground">{label}</p>
            <p className="type-label font-medium">{value}</p>
          </div>
        ))}
      </div>
      <p className="type-small text-muted-foreground">{copy.countsHint}</p>
    </div>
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
    <div className="flex flex-col gap-[var(--space-3)]">
      <p className="type-small text-muted-foreground">{copy.printHint}</p>
      <div className="grid gap-[var(--space-3)] md:grid-cols-2">
        {docTypes.map((docType) => {
          const options = library.templates.filter((t) => t.docType === docType && !t.retired);
          return (
            <div key={docType} className="consult-card flex flex-col gap-[var(--space-2)]">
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
        <div className="consult-card flex flex-col gap-[var(--space-2)]">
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
    </div>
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
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function reset(user: HqSuperAdmin) {
    setBusy(true);
    setMessage(null);
    const result = await resetSuperAdmin(hospital.id, user.id);
    setBusy(false);
    setMessage(
      result.ok
        ? {
            ok: true,
            text: fill(copy.superAdminTemp, {
              email: user.email,
              password: result.data.temporaryPassword,
            }),
          }
        : { ok: false, text: copy.superAdminFailed },
    );
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const result = await createSuperAdmin(hospital.id, { name: name.trim(), email: email.trim() });
    setBusy(false);
    setMessage(
      result.ok
        ? {
            ok: true,
            text: fill(copy.superAdminTemp, {
              email: result.data.email,
              password: result.data.temporaryPassword,
            }),
          }
        : { ok: false, text: copy.superAdminFailed },
    );
  }

  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <p className="type-small text-muted-foreground">{copy.superAdminHint}</p>
      {list.length === 0 ? (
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
      ) : (
        <ul className="flex flex-col gap-[var(--space-2)]">
          {list.map((user) => (
            <li
              key={user.id}
              className="consult-card flex flex-wrap items-center gap-[var(--space-3)]"
            >
              <div className="flex-1">
                <p className="type-label font-medium">
                  {user.displayName} · {user.email}
                </p>
                <p className="type-small text-muted-foreground">
                  {user.lastLoginAt
                    ? fill(copy.lastSignIn, { when: formatDateTime(user.lastLoginAt) })
                    : copy.neverSignedIn}
                </p>
              </div>
              {canReset ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void reset(user)}
                >
                  {copy.superAdminReset}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {message ? (
        <p role={message.ok ? 'status' : 'alert'} className="type-label font-medium">
          {message.text}
        </p>
      ) : null}
    </div>
  );
}

/**
 * One page per hospital for HQ (Phase 2.2): counts, branches, modules, print design and logo,
 * terminology and the Super Admin. HQ never enters the hospital; every button talks to an HQ route
 * and the API checks the tick-box permission and the hospital assignment again.
 */
export function HqHospital({
  hospital,
  overview,
  counts,
  library,
  active,
  superAdmins,
}: {
  hospital: IndigoHospitalRow;
  overview: IndigoOverview;
  counts: HqCounts | null;
  library: LibraryOverview | null;
  active: HqActivePrint | null;
  superAdmins: HqSuperAdmin[] | null;
}) {
  const [tab, setTab] = useState<Tab>('overview');
  const can = (permission: string) => (overview.permissions ?? []).includes(permission);
  return (
    <div className="section-stack content-container-inner">
      <div className="cluster-between">
        <div>
          <Link href="/admin" className="type-small underline">
            {copy.back}
          </Link>
          <h1 className="type-heading font-medium">{hospital.name}</h1>
          <p className="type-small text-muted-foreground">
            {hospital.code} · {fill(consoleCopy.status, { status: hospital.status })}
          </p>
        </div>
      </div>
      <div role="tablist" className="flex flex-wrap gap-[var(--space-2)]">
        {TABS.map((t) => (
          <Button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            variant={tab === t ? 'default' : 'outline'}
            onClick={() => setTab(t)}
          >
            {TAB_LABEL[t]}
          </Button>
        ))}
      </div>
      {tab === 'overview' ? <Overview counts={counts} /> : null}
      {tab === 'branches' ? (
        <BranchesTab
          hospital={hospital}
          catalog={overview.moduleCatalog}
          canEdit={can('hq.branches')}
          canStarter={can('hq.onboard')}
        />
      ) : null}
      {tab === 'modules' ? (
        can('hq.modules') ? (
          <div className="flex flex-col gap-[var(--space-3)]">
            <ModuleSwitches hospital={hospital} catalog={overview.moduleCatalog} />
            {hospital.branches.map((branch) => (
              <BranchModuleSwitches
                key={branch.id}
                hospital={hospital}
                branch={branch}
                catalog={overview.moduleCatalog}
              />
            ))}
            {can('hq.onboard') ? <StarterButton hospitalId={hospital.id} /> : null}
          </div>
        ) : (
          <p className="type-small">{hospital.modules.join(', ')}</p>
        )
      ) : null}
      {tab === 'print' ? (
        <PrintTab
          hospital={hospital}
          library={library}
          active={active}
          canPrint={can('hq.print')}
        />
      ) : null}
      {tab === 'terms' ? (
        <Link href="/admin/terminology" className="type-label underline">
          {copy.tabTerms}
        </Link>
      ) : null}
      {tab === 'superAdmin' ? (
        <SuperAdminTab
          hospital={hospital}
          admins={superAdmins}
          canReset={can('hq.superadmin.reset')}
        />
      ) : null}
    </div>
  );
}
