'use client';

import { Alert } from '@/components/ui/alert';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { SettingBlock } from '@/components/settings/setting-block';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { FormActions } from '@/components/ui/form-blocks';
import { Panel } from '@/components/ui/panel';
import { TwoLine } from '@/components/ui/two-line';
import { Modal } from '@/components/ui/modal';
import { InputField, SelectField } from '@/components/ui/field';
import { settingsScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { adminTableCopy } from '@/config/staff-copy/admin';
import { errorMessageFor } from '@/lib/patients/client';
import { createRole, roleAction, updateRole } from '@/lib/staff/client';
import { staffErrorMessage } from '@/lib/staff/errors';
import {
  ADMIN_LEVEL_CODES,
  type CatalogPermission,
  type RoleTemplate,
  type RoleView,
  type RolesListResponse,
} from '@/lib/staff/types';

const copy = staffCopy.staffAdmin.roles;
const table = adminTableCopy.roles;

type Flash = { kind: 'ok' | 'error'; text: string } | null;
type Draft = { name: string; description: string; codes: Set<string> };

const draftOf = (role: RoleView | null): Draft => ({
  name: role?.name ?? '',
  description: role?.description ?? '',
  codes: new Set(role?.permissionCodes ?? []),
});

/**
 * The roles of the hospital. A SuperAdmin makes and changes roles by ticking powers (permissions)
 * grouped by area, or by starting from a ready-made role. The two ready-made Admin roles are shown
 * but never edited. A role people still hold cannot be switched off. A role that manages staff or
 * roles is the Super Admin's to make and change. The API checks everything.
 */
export function RolesManager({
  initial,
  catalog,
  templates,
  initialErrorCode,
}: {
  initial: RolesListResponse | null;
  catalog: CatalogPermission[] | null;
  templates: RoleTemplate[];
  initialErrorCode: string | null;
}) {
  const canWrite = initial?.canWrite ?? false;
  const canMakeAdmin = initial?.canMakeAdminRoles !== false;
  const [roles, setRoles] = useState(initial?.items ?? []);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>(draftOf(null));
  const [templateKey, setTemplateKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<Flash>(null);
  const busy = useRef(false);

  useEffect(() => {
    if (flash?.kind !== 'ok') {
      return;
    }
    const timer = setTimeout(() => setFlash(null), settingsScreenConfig.savedMessageMs);
    return () => clearTimeout(timer);
  }, [flash]);

  const groups = useMemo(() => {
    const out = new Map<string, CatalogPermission[]>();
    for (const p of catalog ?? []) {
      out.set(p.group, [...(out.get(p.group) ?? []), p]);
    }
    return [...out.entries()];
  }, [catalog]);

  if (!initial || !catalog) {
    return (
      <SettingBlock title={copy.title} description={copy.description}>
        <Alert tone="danger">
          {initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError}
        </Alert>
      </SettingBlock>
    );
  }

  function open(role: RoleView | null) {
    setEditing(role?.id ?? 'new');
    setDraft(draftOf(role));
    setTemplateKey('');
    setFlash(null);
  }

  function applyTemplate(key: string) {
    setTemplateKey(key);
    const template = templates.find((t) => t.key === key);
    if (!template) {
      return;
    }
    setDraft((d) => ({
      ...d,
      name: d.name || template.name,
      description: d.description || template.description,
      codes: new Set(template.permissionCodes),
    }));
    setFlash({ kind: 'ok', text: copy.form.templateApplied.replace('{name}', template.name) });
  }

  function toggle(code: string) {
    setDraft((d) => {
      const codes = new Set(d.codes);
      if (codes.has(code)) {
        codes.delete(code);
      } else {
        codes.add(code);
      }
      return { ...d, codes };
    });
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>, role: RoleView | null) {
    event.preventDefault();
    if (busy.current) {
      return;
    }
    if (draft.codes.size === 0) {
      setFlash({ kind: 'error', text: copy.form.powersNone });
      return;
    }
    busy.current = true;
    setSaving(true);
    setFlash(null);
    const body = {
      name: draft.name,
      description: draft.description,
      permissionCodes: [...draft.codes],
    };
    const result = role ? await updateRole(role.id, body) : await createRole(body);
    busy.current = false;
    setSaving(false);
    if (!result.ok) {
      setFlash({ kind: 'error', text: staffErrorMessage(result) });
      return;
    }
    setRoles((rows) =>
      role ? rows.map((r) => (r.id === role.id ? result.data : r)) : [...rows, result.data],
    );
    setEditing(null);
    setFlash({ kind: 'ok', text: role ? copy.form.saved : copy.form.created });
  }

  async function toggleActive(role: RoleView) {
    if (busy.current) {
      return;
    }
    busy.current = true;
    setFlash(null);
    const result = await roleAction(role.id, role.isActive ? 'deactivate' : 'reactivate');
    busy.current = false;
    if (!result.ok) {
      setFlash({ kind: 'error', text: staffErrorMessage(result) });
      return;
    }
    setRoles((rows) => rows.map((r) => (r.id === role.id ? result.data : r)));
    setFlash({
      kind: 'ok',
      text: (role.isActive ? copy.actions.switchedOff : copy.actions.switchedOn).replace(
        '{name}',
        role.name,
      ),
    });
  }

  const form = (role: RoleView | null) => (
    <form
      onSubmit={(event) => void onSubmit(event, role)}
      noValidate
      className="staff-form"
      aria-label={role ? copy.form.editTitle.replace('{name}', role.name) : copy.form.addTitle}
    >
      {flash ? (
        <p
          role={flash.kind === 'error' ? 'alert' : 'status'}
          className={`type-label ${flash.kind === 'error' ? 'text-destructive' : 'text-foreground'}`}
        >
          {flash.text}
        </p>
      ) : null}
      <fieldset disabled={saving} className="staff-form-grid">
        <div>
          <InputField
            label={copy.form.name}
            value={draft.name}
            autoComplete="off"
            onChange={(event) => setDraft((d) => ({ ...d, name: event.target.value }))}
          />
        </div>
        <div>
          <InputField
            label={copy.form.description}
            value={draft.description}
            autoComplete="off"
            onChange={(event) => setDraft((d) => ({ ...d, description: event.target.value }))}
          />
        </div>
        <div className="staff-form-wide">
          <SelectField
            label={copy.form.template}
            value={templateKey}
            onChange={(event) => applyTemplate(event.target.value)}
          >
            <option value="">{copy.form.templateNone}</option>
            {templates.map((t) => (
              <option key={t.key} value={t.key}>
                {t.name}
              </option>
            ))}
          </SelectField>
        </div>
      </fieldset>
      <fieldset disabled={saving} className="staff-box">
        <legend className="type-label-strong">
          {copy.form.powersHeading}{' '}
          <span className="type-small text-muted-foreground">
            ({copy.form.selected.replace('{n}', String(draft.codes.size))})
          </span>
        </legend>
        <div className="staff-groups staff-powers">
          {groups.map(([group, items]) => (
            <fieldset key={group} className="staff-group">
              <legend className="type-label-strong">{copy.groupNames[group] ?? group}</legend>
              {items.map((p) => (
                <label key={p.code} className="settings-check settings-check-inline">
                  <input
                    type="checkbox"
                    checked={draft.codes.has(p.code)}
                    disabled={!canMakeAdmin && ADMIN_LEVEL_CODES.includes(p.code)}
                    onChange={() => toggle(p.code)}
                  />
                  <span className="type-label">
                    {p.description}
                    {!canMakeAdmin && ADMIN_LEVEL_CODES.includes(p.code) ? (
                      <span className="type-small text-muted-foreground"> ({copy.adminOnly})</span>
                    ) : null}
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      </fieldset>
      {canMakeAdmin &&
      role &&
      role.assignedCount > 0 &&
      !role.permissionCodes.some((c) => ADMIN_LEVEL_CODES.includes(c)) &&
      ADMIN_LEVEL_CODES.some((c) => draft.codes.has(c)) ? (
        <p role="note" className="type-label-strong">
          {copy.form.becomesAdmin}
        </p>
      ) : null}
      <FormActions footer>
        <Button type="button" variant="outline" disabled={saving} onClick={() => setEditing(null)}>
          {copy.form.cancel}
        </Button>
        <Button type="submit" disabled={saving} className="touch-target">
          {saving ? copy.form.saving : copy.form.save}
        </Button>
      </FormActions>
    </form>
  );

  const actions = (role: RoleView) =>
    role.isSystem ? (
      <span className="type-small text-muted-foreground">{copy.fixedNote}</span>
    ) : role.locked ? (
      <span className="type-small text-muted-foreground">{copy.lockedNote}</span>
    ) : canWrite ? (
      <div className="staff-row-actions">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-haspopup="dialog"
          aria-label={`${role.name}: ${copy.edit}`}
          onClick={() => open(role)}
        >
          {copy.edit}
        </Button>
        {role.isActive && role.assignedCount === 0 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`${role.name}: ${copy.actions.switchOff}`}
            onClick={() => void toggleActive(role)}
          >
            {copy.actions.switchOff}
          </Button>
        ) : null}
        {!role.isActive ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`${role.name}: ${copy.actions.switchOn}`}
            onClick={() => void toggleActive(role)}
          >
            {copy.actions.switchOn}
          </Button>
        ) : null}
      </div>
    ) : null;

  const columns: DataTableColumn<RoleView>[] = [
    {
      id: 'role',
      header: table.role,
      cell: (role) => <TwoLine primary={role.name} secondary={role.description} />,
    },
    {
      id: 'type',
      header: table.type,
      nowrap: true,
      cell: (role) => (
        <div className="staff-tags">
          {role.isSystem ? (
            <Badge variant="info">{copy.readyMade}</Badge>
          ) : role.isActive ? (
            <Badge variant="neutral">{table.custom}</Badge>
          ) : null}
          {!role.isActive ? <Badge variant="neutral">{copy.switchedOff}</Badge> : null}
        </div>
      ),
    },
    { id: 'powers', header: table.powers, cell: (role) => role.permissionCodes.length },
    { id: 'holders', header: table.holders, cell: (role) => role.assignedCount },
    { id: 'action', header: table.action, cell: actions },
  ];

  const someHeld =
    canWrite && roles.some((r) => !r.isSystem && !r.locked && r.isActive && r.assignedCount > 0);

  return (
    <Panel
      title={table.templates}
      table
      action={
        canWrite ? (
          <Button type="button" className="touch-target" onClick={() => open(null)}>
            {copy.add}
          </Button>
        ) : null
      }
    >
      {!canWrite ? <p className="type-label text-muted-foreground">{copy.readOnly}</p> : null}
      {editing === null && flash ? (
        <p
          role={flash.kind === 'error' ? 'alert' : 'status'}
          className={`type-label ${flash.kind === 'error' ? 'text-destructive' : 'text-foreground'}`}
        >
          {flash.text}
        </p>
      ) : null}
      {editing ? (
        <Modal
          wide
          title={
            editing === 'new'
              ? copy.form.addTitle
              : copy.form.editTitle.replace(
                  '{name}',
                  roles.find((r) => r.id === editing)?.name ?? '',
                )
          }
          onClose={() => setEditing(null)}
        >
          {form(editing === 'new' ? null : (roles.find((r) => r.id === editing) ?? null))}
        </Modal>
      ) : null}
      {roles.length === 0 ? (
        <p className="type-label text-muted-foreground">{copy.empty}</p>
      ) : (
        <DataTable<RoleView>
          ariaLabel={table.templates}
          rows={roles}
          columns={columns}
          stacksBelow="medium"
        />
      )}
      {someHeld ? (
        <p className="type-small text-muted-foreground">{table.heldCannotDeactivate}</p>
      ) : null}
    </Panel>
  );
}
