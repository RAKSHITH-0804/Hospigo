'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InputField, SelectField } from '@/components/ui/field';
import { FormActions } from '@/components/ui/form-blocks';
import { Modal } from '@/components/ui/modal';
import { SearchBox } from '@/components/ui/search-box';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { loadDoctors, newIdempotencyKey } from '@/lib/opd/client';
import { searchTests } from '@/lib/opd/tests-client';
import type { TestItem } from '@/lib/opd/tests-types';
import type { OpdDoctor } from '@/lib/opd/types';
import {
  ABORTED_CODE,
  buildListPath,
  PATIENTS_API,
  patientsApi,
  type PatientsApiError,
} from '@/lib/patients/client';
import { digitsOnly } from '@/lib/patients/format';
import type { PatientListResponse, RegisterPatientBody } from '@/lib/patients/types';
import { createReceptionOrder } from '@/lib/radiology/client';
import { radiologyErrorMessage } from '@/lib/radiology/errors';

const copy = staffCopy.investigations.scanOrder;
const form = staffCopy.patients.form;

/** How many matches the patient search and the scan search show, and how long to wait after typing (milliseconds). */
const SEARCH_LIMIT = 8;
const SEARCH_DELAY_MS = 250;
/** The most digits an age and a phone number may have. */
const AGE_DIGITS = 3;
const PHONE_DIGITS = 15;

type ChosenPatient = { id: string; uhid: string; name: string };

/**
 * "New scan order" (a window on the Investigations page, no page of its own): the reception raises a scan for a patient who
 * comes without a consultation. Find the patient by UHID, name or phone (or register one with only name, age, gender and
 * phone), pick the scans, an optional referring doctor (empty = walk-in) and the emergency flag. The scan then waits in
 * Tests to bill for the normal bill and receipt. One key per click: a double click cannot create two orders.
 */
export function NewScanOrder({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const [patient, setPatient] = useState<ChosenPatient | null>(null);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<PatientListResponse['items'] | null>(null);
  const [searchError, setSearchError] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [regName, setRegName] = useState('');
  const [regAge, setRegAge] = useState('');
  const [regGender, setRegGender] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regBusy, setRegBusy] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);

  const [scanQuery, setScanQuery] = useState('');
  const [scanHits, setScanHits] = useState<TestItem[] | null>(null);
  const [scans, setScans] = useState<TestItem[]>([]);
  const [doctors, setDoctors] = useState<OpdDoctor[]>([]);
  const [doctorId, setDoctorId] = useState('');
  const [emergency, setEmergency] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keyRef = useRef(newIdempotencyKey());

  // the doctors of the branch, once
  useEffect(() => {
    let alive = true;
    void loadDoctors().then((result) => {
      if (alive && result.ok) {
        setDoctors(result.data.items);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  // live patient search (UHID, name or phone)
  useEffect(() => {
    if (patient || query.trim().length < 2) {
      setMatches(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void patientsApi<PatientListResponse>(
        buildListPath({ sort: 'newest', page: 1, pageSize: SEARCH_LIMIT, q: query }),
        { signal: controller.signal },
      ).then((result) => {
        if (result.ok) {
          setMatches(result.data.items);
          setSearchError(false);
        } else if (result.code !== ABORTED_CODE) {
          setSearchError(true);
        }
      });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, patient]);

  // live scan search (scans only)
  useEffect(() => {
    if (scanQuery.trim().length < 1) {
      setScanHits(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void searchTests(scanQuery, SEARCH_LIMIT, controller.signal, 'RADIOLOGY').then((result) => {
        if (result.ok) {
          setScanHits(result.data.items);
        }
      });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [scanQuery]);

  function choose(p: ChosenPatient) {
    setPatient(p);
    setQuery('');
    setMatches(null);
    setRegistering(false);
    setError(null);
  }

  async function register() {
    setRegError(null);
    const age = Number(regAge.trim());
    if (regName.trim() === '' || !Number.isInteger(age) || age < 0 || age > 130) {
      setRegError(copy.registerFailed);
      return;
    }
    setRegBusy(true);
    const body: RegisterPatientBody = {
      name: regName.trim(),
      ageYears: age,
      ...(regGender ? { gender: regGender } : {}),
      ...(regPhone.trim() ? { phone: digitsOnly(regPhone, PHONE_DIGITS) } : {}),
    };
    const result = await patientsApi<{ id: string; uhid: string }>(PATIENTS_API, {
      method: 'POST',
      body,
    });
    setRegBusy(false);
    if (result.ok) {
      choose({ id: result.data.id, uhid: result.data.uhid, name: body.name });
      return;
    }
    setRegError(registerMessage(result));
    if (result.matches && result.matches.length > 0) {
      setQuery(result.matches[0]?.uhid ?? '');
    }
  }

  async function create() {
    if (!patient) {
      setError(copy.needPatient);
      return;
    }
    if (scans.length === 0) {
      setError(copy.needScan);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await createReceptionOrder({
      patientId: patient.id,
      chargeItemIds: scans.map((s) => s.id),
      ...(doctorId ? { referredByDoctorProfileId: doctorId } : {}),
      emergency,
      idempotencyKey: keyRef.current,
    });
    setBusy(false);
    if (result.ok) {
      onCreated();
      return;
    }
    // a failed try may be retried with the same key; a changed order asks for a new one
    setError(radiologyErrorMessage(result) || copy.failed);
  }

  const addScan = (item: TestItem) => {
    if (!scans.some((s) => s.id === item.id)) {
      keyRef.current = newIdempotencyKey();
      setScans([...scans, item]);
    }
    setScanQuery('');
    setScanHits(null);
    setError(null);
  };

  return (
    <Modal title={copy.dialogTitle} onClose={onClose} form>
      <div className="section-stack rad-dialog">
        <p className="type-small text-muted-foreground">{copy.intro}</p>
        {error ? <Alert tone="danger">{error}</Alert> : null}

        <fieldset className="dialog-group">
          <legend className="type-label-strong">{copy.patientGroup}</legend>
          <p className="type-label text-muted-foreground">{copy.patientHint}</p>
          {patient ? (
            <div className="flex flex-wrap items-center gap-[var(--space-2)]">
              <span className="type-label-strong">
                {fill(copy.patientChosen, { name: patient.name, uhid: patient.uhid })}
              </span>
              <Button
                type="button"
                variant="outline"
                className="touch-target"
                onClick={() => setPatient(null)}
              >
                {copy.changePatient}
              </Button>
            </div>
          ) : (
            <>
              <SearchBox
                label={copy.searchLabel}
                placeholder={copy.searchPlaceholder}
                value={query}
                autoComplete="off"
                onChange={(e) => setQuery(e.target.value)}
              />
              {searchError ? <Alert tone="danger">{copy.searchFailed}</Alert> : null}
              {matches && matches.length > 0 ? (
                <ul className="flex flex-col gap-[var(--space-1)]" aria-label={copy.searchLabel}>
                  {matches.map((m) => (
                    <li key={m.id}>
                      <Button
                        type="button"
                        variant="outline"
                        className="touch-target w-full justify-start"
                        onClick={() => choose({ id: m.id, uhid: m.uhid, name: m.name })}
                      >
                        {fill(copy.patientChosen, { name: m.name, uhid: m.uhid })}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {matches && matches.length === 0 ? (
                <p className="type-label text-muted-foreground" role="status">
                  {copy.searchEmpty}
                </p>
              ) : null}
              {registering ? (
                <div className="section-stack">
                  {regError ? <Alert tone="danger">{regError}</Alert> : null}
                  <InputField
                    label={copy.nameLabel}
                    value={regName}
                    maxLength={120}
                    autoComplete="off"
                    onChange={(e) => setRegName(e.target.value)}
                  />
                  <div className="form-grid">
                    <InputField
                      label={copy.ageLabel}
                      value={regAge}
                      inputMode="numeric"
                      maxLength={3}
                      autoComplete="off"
                      onChange={(e) => setRegAge(digitsOnly(e.target.value, AGE_DIGITS))}
                    />
                    <SelectField
                      label={copy.genderLabel}
                      value={regGender}
                      onChange={(e) => setRegGender(e.target.value)}
                    >
                      <option value="">{copy.genderPlaceholder}</option>
                      <option value={form.genderMaleValue}>{form.genderMale}</option>
                      <option value={form.genderFemaleValue}>{form.genderFemale}</option>
                      <option value={form.genderOtherValue}>{form.genderOther}</option>
                    </SelectField>
                    <InputField
                      label={copy.phoneLabel}
                      value={regPhone}
                      inputMode="tel"
                      maxLength={15}
                      autoComplete="off"
                      onChange={(e) => setRegPhone(digitsOnly(e.target.value, PHONE_DIGITS))}
                    />
                  </div>
                  <div>
                    <Button
                      type="button"
                      className="touch-target"
                      disabled={regBusy}
                      onClick={() => void register()}
                    >
                      {regBusy ? copy.registering : copy.register}
                    </Button>
                  </div>
                </div>
              ) : (
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    className="touch-target"
                    onClick={() => {
                      setRegistering(true);
                      setRegName(/\d/.test(query) ? '' : query.trim());
                    }}
                  >
                    {copy.newPatient}
                  </Button>
                </div>
              )}
            </>
          )}
        </fieldset>

        <div className="rad-order-cols">
          <fieldset className="dialog-group" disabled={busy}>
            <legend className="type-label-strong">{copy.scansGroup}</legend>
            <p className="type-label text-muted-foreground">{copy.scansHint}</p>
            <SearchBox
              label={copy.scanSearchLabel}
              placeholder={copy.scanSearchPlaceholder}
              value={scanQuery}
              autoComplete="off"
              onChange={(e) => setScanQuery(e.target.value)}
            />
            {scanHits && scanHits.length > 0 ? (
              <ul className="flex flex-col gap-[var(--space-1)]" aria-label={copy.scanSearchLabel}>
                {scanHits.map((s) => (
                  <li key={s.id}>
                    <Button
                      type="button"
                      variant="outline"
                      className="touch-target w-full justify-start"
                      onClick={() => addScan(s)}
                    >
                      {s.name}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
            {scanHits && scanHits.length === 0 ? (
              <p className="type-label text-muted-foreground" role="status">
                {copy.scanNone}
              </p>
            ) : null}
            {scans.length > 0 ? (
              <ul className="flex flex-wrap gap-[var(--space-2)]">
                {scans.map((s) => (
                  <li key={s.id}>
                    <Badge variant="info" className="gap-[var(--space-1)]">
                      {s.name}
                      <button
                        type="button"
                        className="inline-flex"
                        aria-label={fill(copy.scanRemove, { name: s.name })}
                        onClick={() => {
                          keyRef.current = newIdempotencyKey();
                          setScans(scans.filter((x) => x.id !== s.id));
                        }}
                      >
                        <X aria-hidden="true" className="size-[var(--size-icon-menu)]" />
                      </button>
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : null}
          </fieldset>

          <fieldset className="dialog-group" disabled={busy}>
            <legend className="type-label-strong">{copy.referralGroup}</legend>
            <p className="type-label text-muted-foreground">{copy.referralHint}</p>
            <SelectField
              label={copy.referralLabel}
              value={doctorId}
              onChange={(e) => {
                keyRef.current = newIdempotencyKey();
                setDoctorId(e.target.value);
              }}
            >
              <option value="">{copy.walkInOption}</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </SelectField>
            <Checkbox
              label={copy.emergencyLabel}
              hint={copy.emergencyHint}
              checked={emergency}
              onChange={(e) => {
                keyRef.current = newIdempotencyKey();
                setEmergency(e.target.checked);
              }}
            />
          </fieldset>
        </div>

        <FormActions footer>
          <Button type="button" variant="outline" className="touch-target" onClick={onClose}>
            {copy.close}
          </Button>
          <Button
            type="button"
            className="touch-target"
            disabled={busy}
            onClick={() => void create()}
          >
            {busy ? copy.creating : copy.create}
          </Button>
        </FormActions>
      </div>
    </Modal>
  );
}

/** The calm sentence for a refused registration (never the upstream text). */
function registerMessage(error: PatientsApiError): string {
  if (error.status === 409 && error.matches && error.matches.length > 0) {
    return copy.duplicate;
  }
  if (error.fieldErrors && Object.values(error.fieldErrors).includes('REQUIRED')) {
    return copy.moreRequired;
  }
  return copy.registerFailed;
}
