'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useBedChange } from '@/components/ipd/bed-dialogs';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { refusalOf } from '@/components/ui/field-errors';
import { Modal } from '@/components/ui/modal';
import { staffCopy } from '@/config/staff-copy';
import { ipdGet, ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage, ipdFieldErrors } from '@/lib/ipd/errors';
import type { VisitingDoctorList } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

type Doctor = VisitingDoctorList['items'][number];

/** Link a login, or end the link with a reason. */
function LoginDialog({
  doctor,
  logins,
  onClose,
  onDone,
}: {
  doctor: Doctor;
  logins: VisitingDoctorList['logins'];
  onClose: () => void;
  onDone: () => void;
}) {
  const copy = staffCopy.ipd.visiting;
  const ending = doctor.login !== null;
  const [value, setValue] = useState('');
  const change = useBedChange(onDone, (refused) =>
    ipdFieldErrors(refused, { reason: ['value', staffCopy.ipd.fieldErrors.reason] }),
  );
  const close = () => change.close(onClose);
  const needed = ending ? copy.needReason : copy.needLogin;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const refusal = refusalOf(!value.trim() && ['value', needed, needed]);
    if (refusal) {
      change.refuse(refusal);
      return;
    }
    const path = `visiting-doctors/${doctor.id}/login`;
    void change.send(ending ? `${path}/end` : path, ending ? { reason: value } : { userId: value });
  }

  const set = (next: string) => {
    change.fields.clear('value');
    setValue(next);
  };

  return (
    <Modal
      form
      size="small"
      title={fill(ending ? copy.unlinkTitle : copy.linkTitle, { name: doctor.name })}
      onClose={close}
    >
      <form ref={change.fields.box} className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        {ending ? (
          <InputField
            label={copy.reason}
            value={value}
            maxLength={160}
            error={change.fields.errors.value}
            onChange={(e) => set(e.target.value)}
          />
        ) : (
          <SelectField
            label={copy.login}
            value={value}
            hint={copy.linkHint}
            error={change.fields.errors.value}
            onChange={(e) => set(e.target.value)}
          >
            <option value="">{copy.chooseLogin}</option>
            {logins.map((l) => (
              <option key={l.userId} value={l.userId}>
                {`${l.name} · ${l.email}`}
              </option>
            ))}
          </SelectField>
        )}
        <div className="settings-actions ipd-dialog-foot">
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
          </Button>
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving ? staffCopy.ipd.admit.saving : ending ? copy.unlink : copy.link}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** IPD setup: the hospital's outside doctors and their logins. Shown only when one is saved. */
export function VisitingDoctorsCard({ onChanged }: { onChanged: () => void }) {
  const copy = staffCopy.ipd.visiting;
  const [list, setList] = useState<VisitingDoctorList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState<Doctor | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const result = await ipdGet<VisitingDoctorList>('visiting-doctors');
    if (result.ok) setList(result.data);
    else setError(ipdErrorMessage(result));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function changed() {
    setLinking(null);
    await load();
    onChanged();
  }

  async function switchActive(doctor: Doctor) {
    setSaving(true);
    setError(null);
    const result = await ipdSend('POST', `visiting-doctors/${doctor.id}/active`, {
      active: !doctor.active,
    });
    if (!result.ok) setError(ipdErrorMessage(result));
    await changed();
    setSaving(false);
  }

  const items = list?.items ?? [];
  if (!error && items.length === 0) return null;

  return (
    <IpdCard title={copy.cardTitle} hint={copy.cardHint}>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <DataTable<Doctor>
        ariaLabel={copy.cardTitle}
        stackOnPhone
        rows={items}
        columns={[
          {
            id: 'doctor',
            header: copy.doctor,
            cell: (d) => (
              <>
                <span>{d.name}</span>
                {d.active ? null : <Badge variant="neutral">{copy.off}</Badge>}
              </>
            ),
          },
          { id: 'phone', header: copy.phoneColumn, nowrap: true, cell: (d) => d.phone },
          { id: 'login', header: copy.login, cell: (d) => d.login?.email ?? copy.noLogin },
          {
            id: 'action',
            header: copy.action,
            align: 'end',
            cell: (d) => (
              <div className="cluster">
                {list?.canLink && (d.login || d.active) ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={fill(d.login ? copy.unlinkTitle : copy.linkTitle, { name: d.name })}
                    onClick={() => setLinking(d)}
                  >
                    {d.login ? copy.unlink : copy.link}
                  </Button>
                ) : null}
                {list?.canEdit ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => void switchActive(d)}
                  >
                    {d.active ? copy.switchOff : copy.switchOn}
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]}
      />
      {linking && list ? (
        <LoginDialog
          doctor={linking}
          logins={list.logins}
          onClose={() => setLinking(null)}
          onDone={() => void changed()}
        />
      ) : null}
    </IpdCard>
  );
}
