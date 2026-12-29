'use client';

import { useState, type FormEvent } from 'react';
import { OneTimePassword } from '@/components/admin/one-time-password';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { FormActions, FormCard, FormGrid } from '@/components/ui/form-blocks';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import {
  changeEmployeeEmail,
  createEmployee,
  resetEmployeePassword,
  saveEmployeeHospitals,
  saveEmployeePermissions,
  setEmployeeActive,
} from '@/lib/indigo/client';
import type { IndigoEmployee } from '@/lib/indigo/types';

const copy = staffCopy.admin.console;
const hqCopy = staffCopy.admin.hq;
const PERMISSION_CODES = Object.keys(hqCopy.permissionLabels);

function EmployeeCard({
  employee,
  hospitals,
}: {
  employee: IndigoEmployee;
  hospitals: Array<{ id: string; name: string }>;
}) {
  const [ids, setIds] = useState<string[]>(employee.hospitalIds);
  const [active, setActive] = useState(employee.isActive);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [perms, setPerms] = useState<string[]>(employee.permissions ?? []);
  const [permsSaved, setPermsSaved] = useState(false);
  const [email, setEmail] = useState(employee.email);
  const [newEmail, setNewEmail] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);

  async function newPassword() {
    setBusy(true);
    setMessage(null);
    setSecret(null);
    const result = await resetEmployeePassword(employee.id);
    setBusy(false);
    if (result.ok) {
      setSecret({ email, password: result.data.temporaryPassword });
    } else {
      setMessage({ ok: false, text: copy.employeeAccountFailed });
    }
  }

  async function changeEmail(event: FormEvent) {
    event.preventDefault();
    if (!newEmail.trim()) {
      return;
    }
    setBusy(true);
    setMessage(null);
    setSecret(null);
    const result = await changeEmployeeEmail(employee.id, newEmail.trim());
    setBusy(false);
    if (result.ok) {
      setEmail(result.data.email);
      setNewEmail('');
      setMessage({ ok: true, text: copy.employeeEmailChanged });
    } else {
      setMessage({
        ok: false,
        text: result.status === 409 ? copy.employeeEmailTaken : copy.employeeAccountFailed,
      });
    }
  }

  async function savePerms() {
    setBusy(true);
    const result = await saveEmployeePermissions(employee.id, perms);
    setBusy(false);
    setPermsSaved(result.ok);
  }

  async function save() {
    setBusy(true);
    const result = await saveEmployeeHospitals(employee.id, ids);
    setBusy(false);
    setSaved(result.ok);
  }
  async function toggle() {
    setBusy(true);
    const result = await setEmployeeActive(employee.id, !active);
    setBusy(false);
    if (result.ok) {
      setActive(!active);
    }
  }

  return (
    <li>
      <Panel
        title={`${employee.displayName} · ${email}`}
        action={active ? undefined : <Badge variant="neutral">{copy.employeeInactive}</Badge>}
        className="hq-b-person"
      >
        <fieldset className="hq-b-group">
          <legend className="type-label-strong">
            {fill(copy.employeeAccount, { name: employee.displayName })}
          </legend>
          <form className="hq-b-signin" onSubmit={(event) => void changeEmail(event)} noValidate>
            <InputField
              label={copy.employeeNewEmail}
              type="email"
              value={newEmail}
              disabled={busy}
              onChange={(e) => setNewEmail(e.target.value)}
            />
            <Button type="submit" variant="outline" disabled={busy || !newEmail.trim()}>
              {copy.employeeChangeEmail}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void newPassword()}
            >
              {copy.employeeNewPassword}
            </Button>
          </form>
        </fieldset>
        {secret ? <OneTimePassword email={secret.email} password={secret.password} /> : null}
        {message ? (
          <p role={message.ok ? 'status' : 'alert'} className="type-small">
            {message.text}
          </p>
        ) : null}
        <fieldset className="hq-b-group">
          <legend className="type-label-strong">
            {fill(copy.employeeHospitals, { name: employee.displayName })}
          </legend>
          <div className="hq-b-checks">
            {hospitals.map((hospital) => (
              <label key={hospital.id} className="hq-b-check">
                <input
                  type="checkbox"
                  checked={ids.includes(hospital.id)}
                  disabled={busy}
                  onChange={(event) => {
                    setSaved(false);
                    setIds((current) =>
                      event.target.checked
                        ? [...current, hospital.id]
                        : current.filter((id) => id !== hospital.id),
                    );
                  }}
                />
                {hospital.name}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="hq-b-group">
          <legend className="type-label-strong">
            {fill(hqCopy.permissionsHeading, { name: employee.displayName })}
          </legend>
          <div className="hq-b-checks">
            {PERMISSION_CODES.map((code) => (
              <label key={code} className="hq-b-check">
                <input
                  type="checkbox"
                  checked={perms.includes(code)}
                  disabled={busy}
                  onChange={(event) => {
                    setPermsSaved(false);
                    setPerms((current) =>
                      event.target.checked ? [...current, code] : current.filter((p) => p !== code),
                    );
                  }}
                />
                {hqCopy.permissionLabels[code]}
              </label>
            ))}
          </div>
        </fieldset>
        {permsSaved ? (
          <p role="status" className="type-small">
            {hqCopy.permissionsSaved}
          </p>
        ) : null}
        {saved ? (
          <p role="status" className="type-small">
            {copy.employeeSaved}
          </p>
        ) : null}
        <FormActions footer>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void toggle()}>
            {active ? copy.employeeOff : copy.employeeOn}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void save()}>
            {copy.employeeSaveHospitals}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void savePerms()}>
            {hqCopy.permissionsSave}
          </Button>
        </FormActions>
      </Panel>
    </li>
  );
}

/** The Indigo Owner adds Indigo employees and chooses which hospitals each one may enter. */
export function IndigoEmployees({
  employees,
  hospitals,
}: {
  employees: IndigoEmployee[];
  hospitals: Array<{ id: string; name: string }>;
}) {
  const [list, setList] = useState(employees);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [temp, setTemp] = useState<{ email: string; password: string } | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    setTemp(null);
    const result = await createEmployee({ name: name.trim(), email: email.trim() });
    setBusy(false);
    if (!result.ok) {
      setError(copy.employeeFailed);
      return;
    }
    setTemp({ email: result.data.email, password: result.data.temporaryPassword });
    setList((current) => [
      ...current,
      {
        id: result.data.id,
        email: result.data.email,
        displayName: result.data.displayName,
        isActive: true,
        hospitalIds: [],
        permissions: [],
      },
    ]);
    setName('');
    setEmail('');
  }

  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.employeesTitle} description={copy.employeesHint} />
      <form onSubmit={(event) => void add(event)} noValidate>
        <FormCard title={copy.employeeCreate}>
          <FormGrid>
            <InputField
              label={copy.employeeName}
              value={name}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
            <InputField
              label={copy.employeeEmail}
              type="email"
              value={email}
              disabled={busy}
              onChange={(e) => setEmail(e.target.value)}
            />
          </FormGrid>
          <FormActions footer>
            <Button type="submit" className="touch-target" disabled={busy}>
              {busy ? copy.employeeCreating : copy.employeeCreate}
            </Button>
          </FormActions>
        </FormCard>
      </form>
      {temp ? <OneTimePassword email={temp.email} password={temp.password} /> : null}
      {error ? (
        <p role="alert" className="type-label text-destructive">
          {error}
        </p>
      ) : null}
      {list.length === 0 ? (
        <p className="type-label text-muted-foreground">{copy.employeesEmpty}</p>
      ) : (
        <ul className="flex flex-col gap-[var(--space-3)]">
          {list.map((employee) => (
            <EmployeeCard key={employee.id} employee={employee} hospitals={hospitals} />
          ))}
        </ul>
      )}
    </div>
  );
}
