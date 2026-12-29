'use client';

import { Alert } from '@/components/ui/alert';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { SettingBlock } from '@/components/settings/setting-block';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Panel } from '@/components/ui/panel';
import { TwoLine } from '@/components/ui/two-line';
import { Modal } from '@/components/ui/modal';
import { InputField, SelectField } from '@/components/ui/field';
import { settingsScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { adminTableCopy } from '@/config/staff-copy/admin';
import { rolePermissionCopy as words } from '@/config/staff-copy/role-permissions';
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

/** The plain words shown for a permission; an unknown code keeps the catalogue description. */
const labelOf = (p: CatalogPermission) => words.words[p.code]?.label ?? p.description;
const groupLabel = (group: string) => copy.groupNames[group] ?? group;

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
  const [query, setQuery] = useState('');
  /** The open sections; null until the person opens or closes one (then only the first is open). */
  const [openGroups, setOpenGroups] = useState<Set<string> | null>(null);
  const busy = useRef(false);
  const formId = useId();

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
    setQuery('');
    setOpenGroups(null);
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

  const forbidden = (code: string) => !canMakeAdmin && ADMIN_LEVEL_CODES.includes(code);

  /** Select all / Clear of one section; a box the person may not tick is left as it is. */
  function setSection(items: CatalogPermission[], on: boolean) {
    setDraft((d) => {
      const codes = new Set(d.codes);
      for (const { code } of items) {
        if (forbidden(code)) {
          continue;
        }
        if (on) {
          codes.add(code);
        } else {
          codes.delete(code);
        }
      }
      return { ...d, codes };
    });
  }

  const isOpen = (group: string) => openGroups?.has(group) ?? group === groups[0]?.[0];

  function toggleSection(group: string) {
    const next = new Set(groups.map(([g]) => g).filter(isOpen));
    if (next.has(group)) {
      next.delete(group);
    } else {
      next.add(group);
    }
    setOpenGroups(next);
  }

  const needle = query.trim().toLowerCase();
  const matches = (p: CatalogPermission) =>
    [labelOf(p), words.words[p.code]?.help ?? '', p.description, groupLabel(p.group)].some((t) =>
      t.toLowerCase().includes(needle),
    );
  const shown = groups
    .map(([group, items]) => ({ group, items, found: needle ? items.filter(matches) : items }))
    .filter((s) => s.found.length > 0);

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
      id={formId}
      onSubmit={(event) => void onSubmit(event, role)}
      noValidate
      className="staff-form"
      aria-label={role ? copy.form.editTitle.replace('{name}', role.name) : copy.form.addTitle}
    >
      <fieldset disabled={saving} className="staff-form-grid role-plain-fieldset">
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
      <fieldset disabled={saving} className="role-plain-fieldset role-powers">
        <legend className="type-label-strong">{copy.form.powersHeading}</legend>
        <InputField
          type="search"
          label={words.search}
          value={query}
          autoComplete="off"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter in the search box must not save the role
            if (event.key === 'Enter') {
              event.preventDefault();
            }
          }}
        />
        {shown.length === 0 ? (
          <p className="type-label text-muted-foreground">{words.noMatch}</p>
        ) : null}
        {shown.map(({ group, items, found }) => {
          const expanded = needle !== '' || isOpen(group);
          const bodyId = `${formId}-${group}`;
          const name = groupLabel(group);
          return (
            <section key={group} className="role-section">
              <div className="role-section-head">
                <button
                  type="button"
                  className="role-section-toggle"
                  aria-expanded={expanded}
                  aria-controls={bodyId}
                  onClick={() => toggleSection(group)}
                >
                  {expanded ? (
                    <ChevronDown aria-hidden="true" />
                  ) : (
                    <ChevronRight aria-hidden="true" />
                  )}
                  <span className="type-label-strong">{name}</span>
                  <span className="type-small text-muted-foreground">
                    {words.sectionCount
                      .replace('{n}', String(items.filter((p) => draft.codes.has(p.code)).length))
                      .replace('{total}', String(items.length))}
                  </span>
                </button>
                {needle === '' ? (
                  <div className="role-section-actions">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="touch-target"
                      aria-label={`${name}: ${words.selectAll}`}
                      onClick={() => setSection(items, true)}
                    >
                      {words.selectAll}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="touch-target"
                      aria-label={`${name}: ${words.clear}`}
                      onClick={() => setSection(items, false)}
                    >
                      {words.clear}
                    </Button>
                  </div>
                ) : null}
              </div>
              <div id={bodyId} className="role-section-body" hidden={!expanded}>
                {found.map((p) => {
                  const help = words.words[p.code]?.help;
                  const inputId = `${formId}-${p.code}`;
                  return (
                    <div key={p.code} className="role-permission">
                      <input
                        id={inputId}
                        type="checkbox"
                        checked={draft.codes.has(p.code)}
                        disabled={forbidden(p.code)}
                        aria-describedby={help ? `${inputId}-help` : undefined}
                        onChange={() => toggle(p.code)}
                      />
                      <label htmlFor={inputId} className="type-label">
                        {labelOf(p)}
                        {forbidden(p.code) ? (
                          <span className="type-small text-muted-foreground">
                            {' '}
                            ({copy.adminOnly})
                          </span>
                        ) : null}
                      </label>
                      {help ? (
                        <p id={`${inputId}-help`} className="type-small text-muted-foreground">
                          {help}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </fieldset>
    </form>
  );

  /** Stays in view under the scrolling body: messages, the total and the two buttons. */
  const footer = (role: RoleView | null) => (
    <>
      <div className="role-summary">
        {flash ? (
          <p
            role={flash.kind === 'error' ? 'alert' : 'status'}
            className={`type-label ${flash.kind === 'error' ? 'text-destructive' : 'text-foreground'}`}
          >
            {flash.text}
          </p>
        ) : null}
        {canMakeAdmin &&
        role &&
        role.assignedCount > 0 &&
        !role.permissionCodes.some((c) => ADMIN_LEVEL_CODES.includes(c)) &&
        ADMIN_LEVEL_CODES.some((c) => draft.codes.has(c)) ? (
          <p role="note" className="type-label-strong">
            {copy.form.becomesAdmin}
          </p>
        ) : null}
        <p className="type-label-strong">
          {copy.form.selected.replace('{n}', String(draft.codes.size))}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        className="touch-target"
        disabled={saving}
        onClick={() => setEditing(null)}
      >
        {copy.form.cancel}
      </Button>
      <Button type="submit" form={formId} disabled={saving} className="touch-target">
        {saving ? copy.form.saving : copy.form.save}
      </Button>
    </>
  );

  const actions = (role: RoleView) =>
    role.isSystem ? (
      <span className="type-small text-muted-foreground">{copy.fixedNote}</span>
    ) : role.locked ? (
      <span className="type-small text-muted-foreground">{copy.lockedNote}</span>
    ) : canWrite ? (
      <div className="staff-stack">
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
          {role.isActive ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`${role.name}: ${copy.actions.switchOff}`}
              aria-describedby={role.assignedCount > 0 ? `held-${role.id}` : undefined}
              disabled={role.assignedCount > 0}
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
        {role.isActive && role.assignedCount > 0 ? (
          <p id={`held-${role.id}`} className="type-small text-muted-foreground role-held">
            {role.assignedCount === 1
              ? words.heldByOne
              : words.heldByMany.replace('{n}', String(role.assignedCount))}
          </p>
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
          form
          footer={footer(editing === 'new' ? null : (roles.find((r) => r.id === editing) ?? null))}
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
    </Panel>
  );
}
