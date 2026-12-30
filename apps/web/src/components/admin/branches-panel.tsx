'use client';

import { Building2 } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { StarterButton } from '@/components/admin/starter-button';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { EntityCard } from '@/components/ui/entity-card';
import { InputField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Modal } from '@/components/ui/modal';
import { Panel } from '@/components/ui/panel';
import { Progress } from '@/components/ui/progress';
import { SearchBox } from '@/components/ui/search-box';
import { staffCopy } from '@/config/staff-copy';
import { createHospitalBranch, updateHospitalBranch } from '@/lib/indigo/client';
import { indigoErrorMessage } from '@/lib/indigo/errors';
import type { IndigoBranch, IndigoHospitalRow, IndigoOverview } from '@/lib/indigo/types';
import { fill } from '@/lib/opd/clinical-format';

const copy = staffCopy.hqUi.branches;
const consoleCopy = staffCopy.admin.console;

type Editing = { branch: IndigoBranch; focus: 'name' | 'code' } | null;

/**
 * The branches of one hospital as a searchable table (or cards). Edit, New code,
 * Modules and Switch off use the same HQ routes as before: the API checks the permission, that the
 * branch belongs to the hospital, the access-code rules, and that the last active branch stays on.
 * Access codes are only present in the data for an HQ Admin; HQ Staff see none.
 */
export function BranchesPanel({
  hospital,
  catalog,
  canEdit,
  canStarter,
  onBranchesChange,
  onOpenModules,
}: {
  hospital: IndigoHospitalRow;
  catalog: IndigoOverview['moduleCatalog'];
  canEdit: boolean;
  canStarter: boolean;
  onBranchesChange: (rows: IndigoBranch[]) => void;
  onOpenModules: () => void;
}) {
  const rows = hospital.branches;
  const editFormId = useId();
  const addFormId = useId();
  const hasCodes = rows.some((b) => b.accessCode !== undefined);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'cards' | 'table'>('table');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({
    code: '',
    name: '',
    accessCode: '',
    moduleCodes: [] as string[],
  });

  const held = useMemo(
    () => catalog.filter((m) => hospital.modules.includes(m.code)),
    [catalog, hospital.modules],
  );
  const moduleName = (code: string) => catalog.find((m) => m.code === code)?.name ?? code;
  const needle = query.trim().toLowerCase();
  const shown = rows.filter(
    (b) =>
      needle === '' ||
      [b.name, b.code, b.accessCode ?? ''].some((text) => text.toLowerCase().includes(needle)),
  );

  function openEdit(branch: IndigoBranch, focus: 'name' | 'code') {
    setEditing({ branch, focus });
    setEditName(branch.name);
    setEditCode(branch.accessCode ?? '');
    setEditError(null);
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing || busy) {
      return;
    }
    setBusy(true);
    setEditError(null);
    const result = await updateHospitalBranch(hospital.id, editing.branch.id, {
      name: editName.trim(),
      accessCode: editCode.trim(),
    });
    setBusy(false);
    if (!result.ok) {
      setEditError(indigoErrorMessage(result));
      return;
    }
    onBranchesChange(
      rows.map((b) =>
        b.id === editing.branch.id
          ? { ...b, name: result.data.name, accessCode: result.data.accessCode }
          : b,
      ),
    );
    setEditing(null);
    setMessage({ tone: 'success', text: consoleCopy.branchUpdated });
  }

  async function setActive(branch: IndigoBranch, isActive: boolean) {
    setBusy(true);
    setMessage(null);
    const result = await updateHospitalBranch(hospital.id, branch.id, { isActive });
    setBusy(false);
    if (!result.ok) {
      setMessage({ tone: 'danger', text: indigoErrorMessage(result) });
      return;
    }
    onBranchesChange(
      rows.map((b) => (b.id === branch.id ? { ...b, isActive: result.data.isActive } : b)),
    );
    setMessage({ tone: 'success', text: consoleCopy.branchUpdated });
  }

  async function addBranch(event: FormEvent) {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setEditError(null);
    const result = await createHospitalBranch(hospital.id, {
      code: draft.code.trim(),
      name: draft.name.trim(),
      accessCode: draft.accessCode.trim(),
      moduleCodes: draft.moduleCodes,
    });
    setBusy(false);
    if (!result.ok) {
      setEditError(indigoErrorMessage(result));
      return;
    }
    onBranchesChange([
      ...rows,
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
    setMessage({ tone: 'success', text: consoleCopy.branchAdded });
  }

  const statusBadge = (branch: IndigoBranch) => (
    <Badge variant={branch.isActive ? 'success' : 'neutral'}>
      {branch.isActive ? copy.statusActive : copy.statusOff}
    </Badge>
  );

  const actions = (branch: IndigoBranch) => (
    <>
      {canEdit ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => openEdit(branch, 'name')}
        >
          {consoleCopy.branchEdit}
        </Button>
      ) : null}
      <Button type="button" variant="outline" size="sm" onClick={onOpenModules}>
        {copy.modules}
      </Button>
      {canEdit ? (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => openEdit(branch, 'code')}
          >
            {copy.newCode}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void setActive(branch, !branch.isActive)}
          >
            {branch.isActive ? consoleCopy.branchSwitchOff : consoleCopy.branchSwitchOn}
          </Button>
        </>
      ) : null}
    </>
  );

  const columns: DataTableColumn<IndigoBranch>[] = [
    {
      id: 'name',
      header: consoleCopy.branchTableName,
      cell: (b) => <span className="font-semibold">{b.name}</span>,
    },
    { id: 'code', header: consoleCopy.branchTableCode, cell: (b) => b.code },
    ...(hasCodes
      ? [
          {
            id: 'access',
            header: consoleCopy.branchTableAccess,
            cell: (b: IndigoBranch) => b.accessCode ?? '—',
          },
        ]
      : []),
    {
      id: 'main',
      header: consoleCopy.branchTableMain,
      cell: (b) => (b.isMain ? consoleCopy.branchYes : consoleCopy.branchNo),
    },
    { id: 'status', header: consoleCopy.branchTableStatus, cell: statusBadge },
    {
      id: 'modules',
      header: consoleCopy.branchTableModules,
      cell: (b) => fill(copy.modulesOfTotal, { n: b.modules.length, total: held.length }),
    },
    {
      id: 'actions',
      header: consoleCopy.branchTableActions,
      cell: (b) => <div className="flex flex-wrap gap-[var(--sp-1)]">{actions(b)}</div>,
    },
  ];

  return (
    <div className="flex flex-col gap-[var(--sp-3)]">
      <Panel title={staffCopy.admin.hq.tabBranches} table>
        <div className="kit-toolbar hq-branch-toolbar">
          <SearchBox
            label={copy.search}
            placeholder={copy.search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <span className="type-small text-muted-foreground">
            {fill(copy.workspaces, { n: rows.length })}
          </span>
          <FilterTabs
            label={copy.viewLabel}
            value={view}
            onChange={(value) => setView(value as 'cards' | 'table')}
            items={[
              { value: 'cards', label: copy.viewCards },
              { value: 'table', label: copy.viewTable },
            ]}
          />
          {canEdit ? (
            <Button
              type="button"
              onClick={() => {
                setDraft({
                  code: '',
                  name: '',
                  accessCode: '',
                  moduleCodes: [...hospital.modules],
                });
                setEditError(null);
                setAdding(true);
              }}
            >
              {consoleCopy.branchAdd}
            </Button>
          ) : null}
        </div>

        {shown.length === 0 ? (
          <EmptyState title={copy.noMatch} />
        ) : view === 'cards' ? (
          <div className="kit-card-grid">
            {shown.map((branch) => (
              <EntityCard
                key={branch.id}
                icon={<Building2 className="size-4" />}
                title={branch.name}
                status={statusBadge(branch)}
                actions={actions(branch)}
              >
                <dl className="kit-facts">
                  <div>
                    <dt>{consoleCopy.branchTableCode}</dt>
                    <dd>
                      {branch.code}
                      {branch.isMain ? <Badge variant="info">{copy.mainBranch}</Badge> : null}
                    </dd>
                  </div>
                  {branch.accessCode !== undefined ? (
                    <div>
                      <dt>{consoleCopy.branchTableAccess}</dt>
                      <dd>
                        <code className="kit-code">{branch.accessCode}</code>
                      </dd>
                    </div>
                  ) : null}
                </dl>
                <div className="flex flex-wrap gap-[var(--sp-1)]">
                  {branch.modules.length === 0 ? (
                    <span className="type-small text-muted-foreground">{copy.noModules}</span>
                  ) : (
                    branch.modules.map((code) => (
                      <Badge key={code} variant="info">
                        {moduleName(code)}
                      </Badge>
                    ))
                  )}
                </div>
                <span className="type-small text-muted-foreground">
                  {fill(copy.modulesOfTotal, { n: branch.modules.length, total: held.length })}
                </span>
                <Progress
                  value={branch.modules.length}
                  max={Math.max(held.length, 1)}
                  label={copy.modulesProgress}
                />
              </EntityCard>
            ))}
          </div>
        ) : (
          <DataTable<IndigoBranch>
            caption={staffCopy.admin.hq.tabBranches}
            rows={shown}
            columns={columns}
          />
        )}
      </Panel>

      {canStarter ? <StarterButton hospitalId={hospital.id} /> : null}
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}

      {editing ? (
        <Modal
          form
          title={editing.focus === 'code' ? copy.newCodeTitle : copy.editTitle}
          onClose={() => setEditing(null)}
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setEditing(null)}
              >
                {consoleCopy.branchCancel}
              </Button>
              <Button type="submit" form={editFormId} disabled={busy}>
                {busy ? consoleCopy.branchSaving : consoleCopy.branchSave}
              </Button>
            </>
          }
        >
          <form
            id={editFormId}
            className="flex flex-col gap-[var(--space-3)]"
            onSubmit={(event) => void saveEdit(event)}
          >
            <InputField
              label={consoleCopy.branchName}
              value={editName}
              disabled={busy}
              data-autofocus={editing.focus === 'name' ? '' : undefined}
              onChange={(e) => setEditName(e.target.value)}
            />
            <InputField
              label={consoleCopy.branchAccessCode}
              value={editCode}
              disabled={busy}
              data-autofocus={editing.focus === 'code' ? '' : undefined}
              hint={editing.focus === 'code' ? copy.newCodeHint : undefined}
              onChange={(e) => setEditCode(e.target.value)}
            />
            {editError ? <Alert tone="danger">{editError}</Alert> : null}
          </form>
        </Modal>
      ) : null}

      {adding ? (
        <Modal
          form
          title={copy.addTitle}
          onClose={() => setAdding(false)}
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setAdding(false)}
              >
                {consoleCopy.branchCancel}
              </Button>
              <Button type="submit" form={addFormId} disabled={busy}>
                {busy ? consoleCopy.branchSaving : consoleCopy.branchAdd}
              </Button>
            </>
          }
        >
          <form
            id={addFormId}
            className="flex flex-col gap-[var(--sp-3)]"
            onSubmit={(event) => void addBranch(event)}
          >
            <p className="type-small text-muted-foreground">{consoleCopy.branchAddHint}</p>
            <div className="hq-dialog-two">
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
            <div className="flex flex-wrap gap-[var(--sp-3)]">
              {held.map((module) => (
                <Checkbox
                  key={module.code}
                  label={module.name}
                  checked={draft.moduleCodes.includes(module.code)}
                  disabled={busy}
                  onChange={(event) =>
                    setDraft((d) => ({
                      ...d,
                      moduleCodes: event.target.checked
                        ? [...d.moduleCodes, module.code]
                        : d.moduleCodes.filter((c) => c !== module.code),
                    }))
                  }
                />
              ))}
            </div>
            {editError ? <Alert tone="danger">{editError}</Alert> : null}
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
