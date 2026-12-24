'use client';

import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import { staffCopy } from '@/config/staff-copy';
import { saveHospitalModules } from '@/lib/indigo/client';
import { indigoModulesErrorMessage } from '@/lib/indigo/errors';
import { saveBranchModules } from '@/lib/indigo/library';
import type { IndigoBranch, IndigoHospitalRow, IndigoOverview } from '@/lib/indigo/types';
import { fill } from '@/lib/opd/clinical-format';

const copy = staffCopy.hqUi.matrix;

/** What is switched on: the hospital's modules, and the modules of each branch. */
export type ModulesState = { held: string[]; cells: Record<string, string[]> };

type ModuleRow = { id: string; name: string };

type Ask =
  | { kind: 'hospital'; code: string }
  | { kind: 'cell'; code: string; branch: IndigoBranch }
  | { kind: 'all'; code: string };

const sorted = (list: readonly string[]) => [...list].sort();
const sameList = (a: readonly string[], b: readonly string[]) =>
  JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

function fromHospital(hospital: IndigoHospitalRow): ModulesState {
  return {
    held: [...hospital.modules],
    cells: Object.fromEntries(hospital.branches.map((b) => [b.id, [...b.modules]])),
  };
}

/**
 * The server's own rule when the hospital's modules are saved: a module that is switched on for the
 * hospital is switched on in every ACTIVE branch, a module that is switched off is off everywhere.
 */
function afterHospitalSave(
  before: ModulesState,
  held: string[],
  activeIds: Set<string>,
): ModulesState {
  const cells: Record<string, string[]> = {};
  for (const [branchId, codes] of Object.entries(before.cells)) {
    const kept = codes.filter((code) => held.includes(code));
    const added = activeIds.has(branchId) ? held.filter((code) => !before.held.includes(code)) : [];
    cells[branchId] = [...new Set([...kept, ...added])];
  }
  return { held, cells };
}

/**
 * The Modules matrix of one hospital (HQ): modules as rows, the hospital and each branch as columns, a
 * switch in every cell. Changes are only a draft until Save changes; Discard throws them away; the
 * page asks before they are lost (the parent holds the guard) and before any module is switched off.
 * It lists ALL modules of the catalog in every branch: one the hospital does not hold shows greyed with
 * "Not subscribed". Saving uses the same two HQ routes as before and the API checks the permission,
 * the hospital and the audit again; nothing here is trusted by the server.
 */
export function ModulesMatrix({
  hospital,
  catalog,
  canEdit,
  onSaved,
  onDirtyChange,
}: {
  hospital: IndigoHospitalRow;
  catalog: IndigoOverview['moduleCatalog'];
  canEdit: boolean;
  onSaved: (state: ModulesState) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [saved, setSaved] = useState<ModulesState>(() => fromHospital(hospital));
  const [draft, setDraft] = useState<ModulesState>(() => fromHospital(hospital));
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const branches = hospital.branches;
  const activeIds = useMemo(
    () => new Set(branches.filter((b) => b.isActive).map((b) => b.id)),
    [branches],
  );
  const activeBranches = branches.filter((b) => b.isActive);

  const dirty =
    !sameList(draft.held, saved.held) ||
    branches.some((b) => !sameList(draft.cells[b.id] ?? [], saved.cells[b.id] ?? []));
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const on = (state: ModulesState, branchId: string, code: string) =>
    state.held.includes(code) && (state.cells[branchId] ?? []).includes(code);

  const total = activeBranches.length * catalog.length;
  const enabled = activeBranches.reduce(
    (sum, b) => sum + catalog.filter((m) => on(draft, b.id, m.code)).length,
    0,
  );

  const moduleName = (code: string) => catalog.find((m) => m.code === code)?.name ?? code;

  function setCell(branchId: string, code: string, value: boolean) {
    setDraft((d) => {
      const current = d.cells[branchId] ?? [];
      const next = value ? [...new Set([...current, code])] : current.filter((c) => c !== code);
      return { ...d, cells: { ...d.cells, [branchId]: next } };
    });
  }

  function setHospital(code: string, value: boolean) {
    setDraft((d) => {
      const held = value ? [...new Set([...d.held, code])] : d.held.filter((c) => c !== code);
      const cells = Object.fromEntries(
        branches.map((b) => {
          const current = d.cells[b.id] ?? [];
          if (!value) {
            return [b.id, current.filter((c) => c !== code)];
          }
          return [b.id, activeIds.has(b.id) ? [...new Set([...current, code])] : current];
        }),
      );
      return { held, cells };
    });
  }

  function turnAll(code: string, value: boolean) {
    for (const b of activeBranches) {
      setCell(b.id, code, value);
    }
  }

  function confirmed() {
    if (!ask) {
      return;
    }
    if (ask.kind === 'hospital') {
      setHospital(ask.code, false);
    } else if (ask.kind === 'cell') {
      setCell(ask.branch.id, ask.code, false);
    } else {
      turnAll(ask.code, false);
    }
    setAsk(null);
  }

  const invalid =
    draft.held.length < 1 ||
    activeBranches.some((b) => draft.held.every((code) => !on(draft, b.id, code)));

  async function save() {
    if (busy || invalid || !dirty) {
      return;
    }
    setBusy(true);
    setMessage(null);
    let current = saved;
    if (!sameList(draft.held, saved.held)) {
      const result = await saveHospitalModules(hospital.id, draft.held);
      if (!result.ok) {
        setBusy(false);
        setMessage({ tone: 'danger', text: indigoModulesErrorMessage(result) });
        return;
      }
      current = afterHospitalSave(saved, draft.held, activeIds);
      setSaved(current);
    }
    for (const branch of activeBranches) {
      const wanted = (draft.cells[branch.id] ?? []).filter((c) => draft.held.includes(c));
      if (sameList(wanted, current.cells[branch.id] ?? [])) {
        continue;
      }
      const result = await saveBranchModules(hospital.id, branch.id, wanted);
      if (!result.ok) {
        setBusy(false);
        setMessage({ tone: 'danger', text: indigoModulesErrorMessage(result) });
        onSaved(current);
        return;
      }
      current = { ...current, cells: { ...current.cells, [branch.id]: wanted } };
      setSaved(current);
    }
    setBusy(false);
    setDraft(current);
    onSaved(current);
    setMessage({ tone: 'success', text: copy.savedOk });
  }

  function discard() {
    setDraft(saved);
    setMessage(null);
  }

  const rows: ModuleRow[] = catalog.map((m) => ({ id: m.code, name: m.name }));
  const columns: DataTableColumn<ModuleRow>[] = [
    {
      id: 'module',
      header: copy.columnModule,
      cell: (row) => <span className="font-semibold">{row.name}</span>,
    },
    {
      id: 'hospital',
      header: copy.columnHospital,
      // stacked on a phone, a bare On/Off switch must say whose it is
      labelOnPhone: true,
      cell: (row) => {
        const held = draft.held.includes(row.id);
        return (
          <Switch
            checked={held}
            disabled={!canEdit || busy}
            label={fill(copy.hospitalCellLabel, { module: row.name })}
            onChange={(next) =>
              next ? setHospital(row.id, true) : setAsk({ kind: 'hospital', code: row.id })
            }
          />
        );
      },
    },
    ...branches.map((branch): DataTableColumn<ModuleRow> => ({
      id: `branch-${branch.id}`,
      header: `${branch.name} · ${branch.code}`,
      labelOnPhone: true,
      cell: (row) => {
        const held = draft.held.includes(row.id);
        const value = on(draft, branch.id, row.id);
        return (
          <Switch
            checked={value}
            disabled={!canEdit || busy || !held || !branch.isActive}
            label={fill(copy.cellLabel, { module: row.name, branch: branch.name })}
            offText={!held ? copy.notSubscribed : !branch.isActive ? copy.branchOff : undefined}
            onChange={(next) =>
              next
                ? setCell(branch.id, row.id, true)
                : setAsk({ kind: 'cell', code: row.id, branch })
            }
          />
        );
      },
    })),
    ...(canEdit && activeBranches.length > 0
      ? [
          {
            id: 'all',
            header: copy.columnAll,
            cell: (row: ModuleRow) => {
              const held = draft.held.includes(row.id);
              const allOn = activeBranches.every((b) => on(draft, b.id, row.id));
              return (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy || !held}
                  onClick={() =>
                    allOn ? setAsk({ kind: 'all', code: row.id }) : turnAll(row.id, true)
                  }
                >
                  {allOn ? copy.turnAllOff : copy.turnAllOn}
                </Button>
              );
            },
          },
        ]
      : []),
  ];

  const confirmTitle = !ask
    ? ''
    : ask.kind === 'hospital'
      ? fill(copy.confirmHospital, { module: moduleName(ask.code) })
      : ask.kind === 'cell'
        ? fill(copy.confirmBranch, { module: moduleName(ask.code), branch: ask.branch.name })
        : fill(copy.confirmAll, { module: moduleName(ask.code) });

  return (
    <section className="kit-matrix" aria-labelledby="matrix-title">
      <header className="kit-matrix-head">
        <div>
          <h2 id="matrix-title" className="type-section-title">
            {copy.title}
          </h2>
          <p className="type-label text-muted-foreground">{copy.subtitle}</p>
        </div>
        <Badge variant="info">{fill(copy.enabledCount, { on: enabled, total })}</Badge>
      </header>
      <Progress value={enabled} max={total} label={copy.progressLabel} />
      {branches.length === 0 ? (
        <p className="type-label text-muted-foreground">{copy.noBranches}</p>
      ) : (
        <DataTable<ModuleRow>
          caption={copy.title}
          rows={rows}
          columns={columns}
          stacksBelow="tight"
        />
      )}
      {canEdit ? (
        <p className="type-small text-muted-foreground">{copy.hospitalNote}</p>
      ) : (
        <p className="type-small text-muted-foreground">{copy.readOnly}</p>
      )}
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      {dirty && invalid ? <Alert tone="warning">{copy.atLeastOne}</Alert> : null}
      {canEdit ? (
        <footer className="kit-matrix-foot">
          <span className="type-label text-muted-foreground" role="status">
            {dirty ? copy.unsavedHint : copy.savedAll}
          </span>
          <div className="flex flex-wrap gap-[var(--sp-2)]">
            <Button type="button" variant="outline" disabled={!dirty || busy} onClick={discard}>
              {copy.discard}
            </Button>
            <Button type="button" disabled={!dirty || invalid || busy} onClick={() => void save()}>
              {busy ? copy.saving : copy.save}
            </Button>
          </div>
        </footer>
      ) : null}
      {ask ? (
        <ConfirmDialog
          title={confirmTitle}
          destructive
          confirmLabel={copy.confirmOff}
          onCancel={() => setAsk(null)}
          onConfirm={confirmed}
        >
          {copy.confirmBody}
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
