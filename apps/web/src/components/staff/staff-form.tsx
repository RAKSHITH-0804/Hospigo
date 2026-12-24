'use client';

import { CardHeading } from '@/components/settings/page-title';
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { InputField, SelectField } from '@/components/ui/field';
import { staffCopy } from '@/config/staff-copy';
import { createStaff, updateStaff } from '@/lib/staff/client';
import { staffErrorMessage } from '@/lib/staff/errors';
import type { PersonLevel, StaffBody, StaffMember, StaffOptions } from '@/lib/staff/types';

const copy = staffCopy.staffAdmin.staff.form;

type RoleChoice = { on: boolean; hospital: boolean };

const RANK: Record<PersonLevel, number> = { STAFF: 0, ADMIN: 1, SUPER_ADMIN: 2 };

/**
 * Add or change one staff member. The choices offered come from the API (only the roles and
 * branches the signed-in person may give), and the API checks them all again on save. A person
 * cannot change their own roles or branches, so for "you" those parts are shown but locked.
 */
export function StaffForm({
  options,
  member,
  onSaved,
  onCancel,
}: {
  options: StaffOptions;
  member: StaffMember | null;
  onSaved: (member: StaffMember, message: string) => void;
  onCancel: () => void;
}) {
  const locked = member?.isYou ?? false;
  const [name, setName] = useState(member?.name ?? '');
  const [email, setEmail] = useState(member?.email ?? '');
  const [phone, setPhone] = useState(member?.phone ?? '');
  const [branchIds, setBranchIds] = useState<string[]>(member?.branches.map((b) => b.id) ?? []);
  const [roles, setRoles] = useState<Record<string, RoleChoice>>(() => {
    const out: Record<string, RoleChoice> = {};
    for (const r of member?.roles ?? []) {
      out[r.roleId] = { on: true, hospital: r.scope === 'HOSPITAL' };
    }
    return out;
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  /** A promotion waiting for the address to be confirmed. */
  const [promoting, setPromoting] = useState<StaffBody | null>(null);
  /** The tick on that question; off every time it is asked. */
  const [askNewPassword, setAskNewPassword] = useState(false);

  const limits = options.limits;
  // Only a hospital-wide Admin may choose the scope, and only for roles that are not the fixed system roles.
  const scopeRoles = options.canHospitalScope
    ? options.roles.filter((r) => (roles[r.id]?.on ?? false) && !r.isSystem)
    : [];
  const toggleBranch = (id: string) =>
    setBranchIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const setRole = (id: string, patch: Partial<RoleChoice>) =>
    setRoles((all) => ({ ...all, [id]: { on: false, hospital: false, ...all[id], ...patch } }));

  async function save(body: Partial<StaffBody>) {
    if (!member || busy.current) {
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    const result = await updateStaff(member.id, body);
    busy.current = false;
    setSaving(false);
    setPromoting(null);
    if (!result.ok && result.reason === 'CONFIRM_ADDRESS' && !body.confirmEmail) {
      // the role became an Admin role after this screen was opened: ask now
      setAskNewPassword(false);
      setPromoting(body as StaffBody);
      return;
    }
    if (!result.ok) {
      setError(staffErrorMessage(result));
      return;
    }
    const { activationSent, ...staff } = result.data;
    const message = !body.confirmEmail
      ? copy.saved
      : !body.askNewPassword
        ? staff.status === 'ACTIVE'
          ? copy.promotedKept
          : staff.status === 'INVITED'
            ? copy.promotedNotActivated
            : copy.saved
        : activationSent === undefined
          ? copy.promotedInactive
          : activationSent
            ? copy.promoted.replace('{email}', staff.email)
            : copy.promotedNoMail;
    onSaved(staff, message);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) {
      return;
    }
    const chosen = Object.entries(roles).filter(([, c]) => c.on);
    if (!locked && branchIds.length === 0) {
      setError(copy.needBranch);
      return;
    }
    if (!locked && chosen.length === 0) {
      setError(copy.needRole);
      return;
    }
    // your own email is changed in My profile, so it is not sent from here
    const contact = locked ? { name, phone } : { name, email, phone };
    const body: StaffBody = {
      ...contact,
      email,
      branchIds,
      roles: chosen.map(([roleId, c]) => (c.hospital ? { roleId, scope: 'HOSPITAL' } : { roleId })),
    };
    if (!member) {
      busy.current = true;
      setSaving(true);
      setError(null);
      const result = await createStaff(body);
      busy.current = false;
      setSaving(false);
      if (!result.ok) {
        setError(staffErrorMessage(result));
        return;
      }
      const { staff, activationSent } = result.data;
      onSaved(
        staff,
        activationSent ? copy.added.replace('{email}', staff.email) : copy.addedNoMail,
      );
      return;
    }
    if (locked) {
      await save(contact);
      return;
    }
    const raised = chosen.some(
      ([roleId]) =>
        RANK[options.roles.find((r) => r.id === roleId)?.level ?? 'STAFF'] > RANK[member.level],
    );
    if (raised) {
      setAskNewPassword(false);
      setPromoting(body);
      return;
    }
    await save(body);
  }

  return (
    <form
      onSubmit={(event) => void onSubmit(event)}
      noValidate
      className="settings-panel"
      aria-label={member ? copy.editTitle.replace('{name}', member.name) : copy.addTitle}
    >
      <CardHeading as="p" className="type-label-strong">
        {member ? copy.editTitle.replace('{name}', member.name) : copy.addTitle}
      </CardHeading>
      <fieldset disabled={saving} className="settings-part settings-part-top">
        <div className="settings-field-medium">
          <InputField
            label={copy.name}
            value={name}
            maxLength={limits.nameMax}
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="settings-field-medium">
          <InputField
            label={copy.email}
            type="email"
            hint={locked ? copy.ownEmailHint : member ? copy.emailChangeHint : copy.emailHint}
            readOnly={locked}
            value={email}
            maxLength={limits.emailMax}
            autoComplete="off"
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <div className="settings-field-narrow">
          <InputField
            label={copy.phone}
            type="tel"
            value={phone}
            maxLength={limits.phoneMax}
            autoComplete="off"
            onChange={(event) => setPhone(event.target.value)}
          />
        </div>
      </fieldset>
      {locked ? <p className="type-small text-muted-foreground">{copy.ownRolesNote}</p> : null}
      <fieldset disabled={saving || locked} className="flex flex-col gap-[var(--space-1)]">
        <legend className="type-label-strong">{copy.branches}</legend>
        <ul className="staff-choices">
          {options.branches.map((branch) => (
            <li key={branch.id}>
              <label className="settings-check settings-check-inline">
                <input
                  type="checkbox"
                  checked={branchIds.includes(branch.id)}
                  onChange={() => toggleBranch(branch.id)}
                />
                <span className="type-label">{branch.name}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <fieldset disabled={saving || locked} className="flex flex-col gap-[var(--space-1)]">
        <legend className="type-label-strong">{copy.roles}</legend>
        <p className="type-small text-muted-foreground">{copy.rolesHint}</p>
        <ul className="staff-choices">
          {options.roles.map((role) => {
            const choice = roles[role.id];
            const held = choice?.on ?? false;
            const blocked = !role.assignable && !held;
            return (
              <li key={role.id} className="staff-choice">
                <label className="settings-check settings-check-inline">
                  <input
                    type="checkbox"
                    checked={held}
                    disabled={blocked}
                    onChange={(event) => setRole(role.id, { on: event.target.checked })}
                  />
                  <span className="type-label" title={role.description ?? undefined}>
                    {role.name}
                  </span>
                </label>
                {blocked && role.reason ? (
                  <span className="type-small text-muted-foreground">
                    {copy.notAllowed[role.reason]}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      </fieldset>
      {scopeRoles.length > 0 ? (
        <fieldset disabled={saving || locked} className="flex flex-col gap-[var(--space-1)]">
          <legend className="type-label-strong">{copy.scopeTitle}</legend>
          <p className="type-small text-muted-foreground">{copy.scopeHint}</p>
          <div className="settings-part settings-part-top">
            {scopeRoles.map((role) => (
              <SelectField
                key={role.id}
                label={copy.scopeFor.replace('{role}', role.name)}
                value={roles[role.id]?.hospital ? 'ALL' : 'BRANCHES'}
                onChange={(event) => setRole(role.id, { hospital: event.target.value === 'ALL' })}
              >
                <option value="BRANCHES">{copy.scopeBranches}</option>
                <option value="ALL">{copy.scopeAll}</option>
              </SelectField>
            ))}
          </div>
        </fieldset>
      ) : null}
      {promoting && member ? (
        <ConfirmDialog
          title={copy.promoteTitle.replace('{email}', promoting.email.trim())}
          confirmLabel={copy.promoteYes}
          cancelLabel={copy.promoteNo}
          busy={saving}
          onConfirm={() =>
            void save({ ...promoting, confirmEmail: promoting.email, askNewPassword })
          }
          onCancel={() => setPromoting(null)}
        >
          <p className="type-label">{copy.promoteBody.replace('{name}', member.name)}</p>
          <label className="settings-check settings-check-inline">
            <input
              type="checkbox"
              checked={askNewPassword}
              disabled={saving}
              onChange={(event) => setAskNewPassword(event.target.checked)}
            />
            <span className="type-label">{copy.promoteNewPassword}</span>
          </label>
          {askNewPassword ? (
            <p className="type-small text-muted-foreground">{copy.promoteNewPasswordNote}</p>
          ) : null}
        </ConfirmDialog>
      ) : null}
      <p
        role="alert"
        className="settings-flash settings-flash-lazy type-label text-destructive"
        hidden={!error}
      >
        {error ?? ''}
      </p>
      <div className="settings-actions">
        <Button type="submit" disabled={saving} className="touch-target">
          {saving ? copy.saving : member ? copy.save : copy.addSubmit}
        </Button>
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
          {staffCopy.staffAdmin.staff.done}
        </Button>
      </div>
    </form>
  );
}
