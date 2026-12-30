'use client';

import { Alert } from '@/components/ui/alert';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ImagePicker } from '@/components/images/image-picker';
import { AvailabilityDialog } from '@/components/settings/availability-panel';
import { LeaveRequestsDialog } from '@/components/settings/leave-requests-dialog';
import { SettingBlock } from '@/components/settings/setting-block';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Panel } from '@/components/ui/panel';
import { TwoLine } from '@/components/ui/two-line';
import { BlockDescription, HeaderActions } from '@/components/settings/page-title';
import { Modal } from '@/components/ui/modal';
import { InputField } from '@/components/ui/field';
import { settingsScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import {
  removeDoctorSignature,
  saveDoctorProfile,
  uploadDoctorSignature,
} from '@/lib/doctors/client';
import { pictureErrorMessage } from '@/lib/images/errors';
import type { DoctorProfile, DoctorsListResponse } from '@/lib/doctors/types';
import { errorMessageFor } from '@/lib/patients/client';
import { staffErrorMessage } from '@/lib/staff/errors';

const copy = staffCopy.settings.doctors;
const pictures = staffCopy.pictures.signature;
const availability = staffCopy.availability;
const leave = staffCopy.leave;

type Draft = {
  printedName: string;
  qualifications: string;
  speciality: string;
  registrationNo: string;
  department: string;
};

const draftOf = (d: DoctorProfile): Draft => ({
  printedName: d.printedName ?? '',
  qualifications: d.qualifications ?? '',
  speciality: d.speciality ?? '',
  registrationNo: d.registrationNo ?? '',
  department: d.department ?? '',
});

/**
 * The Admin list of doctors with the details that print on a prescription. A Branch Admin gets only
 * the doctors of their own branch from the API. A locked row (a Super Admin or an Admin) has no Edit
 * for them. Every save goes through the API, which checks the permission, the branch scope and every
 * value.
 */
export function DoctorsList({
  initial,
  initialErrorCode,
  pendingLeaveRequests = null,
  activeBranchName = null,
  filterToActiveBranch = false,
}: {
  initial: DoctorsListResponse | null;
  initialErrorCode: string | null;
  /** Waiting leave requests the Admin may decide (null: unknown, the button shows no number). */
  pendingLeaveRequests?: number | null;
  /** The branch the SuperAdmin switched to (names match doctor.branches). */
  activeBranchName?: string | null;
  /**
   * When true (hospital-wide Admin with a branch switcher), only doctors who work in
   * activeBranchName are listed. Branch Admins already get a scoped list from the API.
   */
  filterToActiveBranch?: boolean;
}) {
  const [items, setItems] = useState(initial?.items ?? []);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [availabilityId, setAvailabilityId] = useState<string | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [pending, setPending] = useState<number | null>(pendingLeaveRequests);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    if (message?.kind !== 'ok') {
      return;
    }
    const timer = setTimeout(() => setMessage(null), settingsScreenConfig.savedMessageMs);
    return () => clearTimeout(timer);
  }, [message]);

  if (!initial) {
    return (
      <SettingBlock title={copy.title} description={copy.description}>
        <Alert tone="danger">
          {initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError}
        </Alert>
      </SettingBlock>
    );
  }
  const { limits, canWrite, images } = initial;

  function open(doctor: DoctorProfile) {
    setEditingId(doctor.id);
    setDraft(draftOf(doctor));
    setMessage(null);
  }

  function closeEdit() {
    setEditingId(null);
    setDraft(null);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    if (busy.current || !draft) {
      return;
    }
    busy.current = true;
    setSaving(true);
    setMessage(null);
    const result = await saveDoctorProfile(id, draft);
    busy.current = false;
    setSaving(false);
    if (!result.ok) {
      setMessage({ kind: 'error', text: staffErrorMessage(result) });
      return;
    }
    setItems((rows) => rows.map((r) => (r.id === id ? result.data : r)));
    setDraft(draftOf(result.data));
    setMessage({ kind: 'ok', text: copy.saved });
  }

  const availabilityDoctor = items.find((d) => d.id === availabilityId) ?? null;
  const editingDoctor = items.find((d) => d.id === editingId) ?? null;
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const value = (text: string | null) => text ?? copy.notSet;
  const shown =
    filterToActiveBranch && activeBranchName
      ? items.filter((d) => d.branches.includes(activeBranchName))
      : items;

  const columns: DataTableColumn<DoctorProfile>[] = [
    {
      id: 'doctor',
      header: copy.columnDoctor,
      cell: (doctor) => (
        <div className="settings-cell-name">
          <span className="type-label-strong">{doctor.name}</span>
          <span className="type-small text-muted-foreground">{doctor.code}</span>
          {doctor.missing.length ? <Badge variant="warning">{copy.missingTag}</Badge> : null}
          {canWrite && doctor.locked ? (
            <span className="type-small text-muted-foreground">{copy.lockedNote}</span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'printed',
      header: copy.columnPrintedAs,
      cell: (doctor) => (
        <TwoLine
          primary={doctor.printName}
          secondary={
            <>
              <span>{copy.columnQualifications}: </span>
              <span>{value(doctor.qualifications)}</span>
            </>
          }
        />
      ),
    },
    {
      id: 'department',
      header: copy.columnDepartment,
      cell: (doctor) => (
        <TwoLine
          primary={value(doctor.department)}
          secondary={
            <>
              <span>{copy.columnSpeciality}: </span>
              <span>{value(doctor.speciality)}</span>
            </>
          }
        />
      ),
    },
    {
      id: 'registration',
      header: copy.columnRegistration,
      cell: (doctor) => value(doctor.registrationNo),
    },
    {
      id: 'signature',
      header: copy.columnSignature,
      cell: (doctor) => (doctor.signature ? copy.signatureAdded : copy.notSet),
    },
    {
      id: 'branches',
      header: copy.columnWorksIn,
      cell: (doctor) => doctor.branches.join(', ') || copy.notSet,
    },
    {
      id: 'actions',
      header: staffCopy.patients.search.columns.actions,
      cell: (doctor) => (
        <div className="cluster">
          {canWrite && !doctor.locked ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-haspopup="dialog"
              aria-label={`${doctor.name}: ${copy.edit}`}
              onClick={() => open(doctor)}
            >
              {copy.edit}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-haspopup="dialog"
            aria-label={`${doctor.name}: ${availability.open}`}
            onClick={() => setAvailabilityId(doctor.id)}
          >
            {availability.open}
          </Button>
          <a
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            href={`/app/settings/prices?kind=DOCTOR_FEE&q=${encodeURIComponent(doctor.code)}`}
            aria-label={`${doctor.name}: ${copy.fees}`}
            title={copy.feesHint}
          >
            {copy.fees}
          </a>
        </div>
      ),
    },
  ];

  return (
    <div className="sb-page">
      {canWrite ? (
        <HeaderActions>
          <Button
            type="button"
            variant="outline"
            className="touch-target"
            aria-haspopup="dialog"
            aria-label={
              pending ? leave.openWithCount.replace('{count}', String(pending)) : leave.open
            }
            onClick={() => setLeaveOpen(true)}
          >
            {leave.open}
            {pending ? (
              <span className="count-badge" aria-hidden="true">
                {pending}
              </span>
            ) : null}
          </Button>
        </HeaderActions>
      ) : null}
      <Panel title={copy.title} table>
        <BlockDescription>{copy.description}</BlockDescription>
        {!canWrite ? <p className="type-label text-muted-foreground">{copy.readOnly}</p> : null}
        <p
          role={message?.kind === 'error' ? 'alert' : 'status'}
          className={`settings-flash settings-flash-lazy type-label ${message?.kind === 'error' ? 'text-destructive' : 'text-foreground'}`}
        >
          {message?.text ?? ''}
        </p>
        {shown.length === 0 ? (
          <p className="type-label text-muted-foreground">{copy.empty}</p>
        ) : (
          <DataTable<DoctorProfile>
            ariaLabel={copy.title}
            stacksBelow="wide"
            columns={columns}
            rows={shown}
            stackOnPhone
          />
        )}
        <p className="type-small text-muted-foreground">{copy.note}</p>
      </Panel>
      {editingDoctor && draft ? (
        <Modal title={copy.editTitle.replace('{name}', editingDoctor.name)} onClose={closeEdit}>
          <form
            onSubmit={(event) => void onSubmit(event, editingDoctor.id)}
            noValidate
            className="section-stack"
          >
            <fieldset disabled={saving} className="sb-form-grid">
              <InputField
                label={copy.printedName}
                value={draft.printedName}
                maxLength={limits.printedName}
                autoComplete="off"
                onChange={(event) => set({ printedName: event.target.value })}
              />
              <InputField
                label={copy.qualifications}
                value={draft.qualifications}
                maxLength={limits.qualifications}
                autoComplete="off"
                onChange={(event) => set({ qualifications: event.target.value })}
              />
              <InputField
                label={copy.speciality}
                value={draft.speciality}
                maxLength={limits.speciality}
                autoComplete="off"
                onChange={(event) => set({ speciality: event.target.value })}
              />
              <InputField
                label={copy.registrationNo}
                value={draft.registrationNo}
                maxLength={limits.registrationNo}
                autoComplete="off"
                onChange={(event) => set({ registrationNo: event.target.value })}
              />
              <InputField
                label={copy.department}
                value={draft.department}
                maxLength={limits.department}
                autoComplete="off"
                onChange={(event) => set({ department: event.target.value })}
              />
            </fieldset>
            <div className="flex flex-col gap-[var(--space-1)]">
              <p className="type-label-strong">{pictures.title}</p>
              <ImagePicker
                image={editingDoctor.signature}
                limits={images}
                canWrite
                alt={`${editingDoctor.name}: ${pictures.alt}`}
                onUpload={async (file) => {
                  const result = await uploadDoctorSignature(editingDoctor.id, file);
                  if (!result.ok) {
                    return pictureErrorMessage(result, images);
                  }
                  setItems((rows) =>
                    rows.map((r) => (r.id === editingDoctor.id ? result.data : r)),
                  );
                  return null;
                }}
                onRemove={async () => {
                  const result = await removeDoctorSignature(editingDoctor.id);
                  if (!result.ok) {
                    return pictureErrorMessage(result, images);
                  }
                  setItems((rows) =>
                    rows.map((r) => (r.id === editingDoctor.id ? result.data : r)),
                  );
                  return null;
                }}
              />
            </div>
            <div className="sb-foot">
              <Button type="button" variant="outline" className="touch-target" onClick={closeEdit}>
                {staffCopy.printValues.cancel}
              </Button>
              <Button type="submit" disabled={saving} className="touch-target">
                {saving ? copy.saving : copy.save}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
      {leaveOpen ? (
        <LeaveRequestsDialog onClose={() => setLeaveOpen(false)} onPendingChange={setPending} />
      ) : null}
      {availabilityDoctor ? (
        <AvailabilityDialog
          doctorId={availabilityDoctor.id}
          doctorName={availabilityDoctor.name}
          onClose={() => setAvailabilityId(null)}
        />
      ) : null}
    </div>
  );
}
