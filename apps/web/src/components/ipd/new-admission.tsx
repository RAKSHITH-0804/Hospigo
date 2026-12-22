'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BedPicker } from '@/components/ipd/bed-picker';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InputField, SelectField } from '@/components/ui/field';
import { PageHeader } from '@/components/ui/page-header';
import { SearchBox } from '@/components/ui/search-box';
import { staffCopy } from '@/config/staff-copy';
import { hospitalLocalToIso } from '@/lib/format-datetime';
import { ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { IpdDoctor } from '@/lib/ipd/types';
import { newIdempotencyKey } from '@/lib/opd/client';
import { ABORTED_CODE, buildListPath, patientsApi } from '@/lib/patients/client';
import { ageDisplay, genderLabel } from '@/lib/patients/format';
import type { PatientListItem, PatientListResponse } from '@/lib/patients/types';

/** How many matches the patient search shows, and how long it waits after typing (milliseconds). */
const SEARCH_LIMIT = 8;
const SEARCH_DELAY_MS = 250;

const SOURCES = ['OPD', 'EMERGENCY', 'ROUTINE', 'REFERRAL_HOSPITAL', 'OUTSIDE_DOCTOR'] as const;

const EMPTY = {
  source: 'OPD',
  consultantId: '',
  reason: '',
  referredBy: '',
  insurerName: '',
  policyNumber: '',
  admittedAt: '',
  attenderName: '',
  attenderRelation: '',
  attenderPhone: '',
  attenderAddress: '',
};

/** Admit a patient: find them, fill in the details and the attender, then choose a bed or wait for one. */
export function NewAdmissionScreen({
  doctors,
  canAllot,
  canRegister,
}: {
  doctors: IpdDoctor[];
  /** ipd.beds.allot: without it the patient can only be put on the waiting list. */
  canAllot: boolean;
  canRegister: boolean;
}) {
  const copy = staffCopy.ipd.admit;
  const router = useRouter();
  const [patient, setPatient] = useState<PatientListItem | null>(null);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<PatientListItem[] | null>(null);
  const [searchError, setSearchError] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [mlc, setMlc] = useState(false);
  const [insured, setInsured] = useState(false);
  const [bedId, setBedId] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  // one key for one admission: a double click or a retry cannot admit twice
  const key = useRef(newIdempotencyKey());
  const half = useRef(false);
  const typedFor = useRef<string | null>(null);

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

  const set = (field: keyof typeof EMPTY) => (event: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [field]: event.target.value }));

  function choose(next: PatientListItem | null) {
    // what was typed for one patient never goes to another
    if (next && typedFor.current && typedFor.current !== next.id) {
      setForm(EMPTY);
      setMlc(false);
      setInsured(false);
      half.current = false;
    }
    if (next) typedFor.current = next.id;
    setPatient(next);
    setBedId('');
    setError(null);
    key.current = newIdempotencyKey();
  }

  async function save(withBed: boolean) {
    if (busy.current) return;
    if (!patient) {
      setError(copy.needPatient);
      return;
    }
    const missing = !form.consultantId
      ? copy.needDoctor
      : !form.reason.trim()
        ? copy.needReason
        : half.current
          ? copy.halfTime
          : withBed && !bedId
            ? copy.needBed
            : null;
    if (missing) {
      setError(missing);
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    const { admittedAt, ...details } = form;
    const when = hospitalLocalToIso(admittedAt);
    const result = await ipdSend('POST', 'admissions', {
      ...details,
      patientId: patient.id,
      mlc,
      insured,
      idempotencyKey: key.current,
      ...(withBed ? { bedId } : {}),
      ...(when ? { admittedAt: when } : {}),
    });
    if (result.ok) {
      // stays busy: the page is left
      router.push(`/app/ipd/admissions/${result.data.id}`);
      return;
    }
    busy.current = false;
    setSaving(false);
    setError(ipdErrorMessage(result));
    setReloadKey((k) => k + 1);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(canAllot);
  }

  const patientLine = (p: PatientListItem) =>
    [p.uhid, genderLabel(p.gender), ageDisplay(p), p.phone].filter(Boolean).join(' · ');

  return (
    <div className="section-stack">
      <PageHeader title={copy.title} description={copy.description} />

      <section className="form-card section-stack" aria-label={copy.patient}>
        <h2 className="type-label-strong">{copy.patient}</h2>
        {patient ? (
          <div className="cluster">
            <strong className="type-label">{patient.name}</strong>
            <span className="type-label text-muted-foreground">{patientLine(patient)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => choose(null)}>
              {copy.change}
            </Button>
          </div>
        ) : (
          <>
            <SearchBox
              label={copy.search}
              placeholder={copy.search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {searchError ? <Alert tone="danger">{copy.searchFailed}</Alert> : null}
            {matches?.length === 0 ? <p className="type-label">{copy.noMatch}</p> : null}
            {matches && matches.length > 0 ? (
              <ul className="row-list">
                {matches.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      className="ipd-bed ipd-choice w-full"
                      onClick={() => choose(m)}
                    >
                      <span className="type-label-strong">{m.name}</span>
                      <span className="type-small text-muted-foreground">{patientLine(m)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {canRegister ? (
              <div>
                <Link href="/app/patients/new" className={buttonVariants({ variant: 'outline' })}>
                  {copy.register}
                </Link>
              </div>
            ) : null}
          </>
        )}
      </section>

      <form className="section-stack" noValidate onSubmit={submit}>
        <div className="settings-columns">
          <section className="form-card section-stack" aria-label={copy.details}>
            <h2 className="type-label-strong">{copy.details}</h2>
            <fieldset disabled={saving} className="form-grid">
              <SelectField label={copy.source} value={form.source} onChange={set('source')}>
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {staffCopy.ipd.sources[s]}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label={copy.consultant}
                value={form.consultantId}
                onChange={set('consultantId')}
                hint={doctors.length === 0 ? copy.noDoctors : undefined}
              >
                <option value="">{copy.chooseDoctor}</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </SelectField>
              <InputField
                label={copy.reason}
                value={form.reason}
                maxLength={500}
                onChange={set('reason')}
              />
              <InputField
                label={copy.referredBy}
                value={form.referredBy}
                onChange={set('referredBy')}
              />
              <InputField
                label={copy.admittedAt}
                type="datetime-local"
                value={form.admittedAt}
                onChange={(e) => {
                  // a date without its time gives an empty value: never read that as "now"
                  half.current = e.target.validity.badInput;
                  set('admittedAt')(e);
                }}
              />
            </fieldset>
            <Checkbox
              label={copy.mlc}
              checked={mlc}
              disabled={saving}
              onChange={(e) => setMlc(e.target.checked)}
            />
            <Checkbox
              label={copy.insured}
              checked={insured}
              disabled={saving}
              onChange={(e) => setInsured(e.target.checked)}
            />
            {insured ? (
              <fieldset disabled={saving} className="form-grid">
                <InputField
                  label={copy.insurer}
                  value={form.insurerName}
                  onChange={set('insurerName')}
                />
                <InputField
                  label={copy.policy}
                  value={form.policyNumber}
                  onChange={set('policyNumber')}
                />
              </fieldset>
            ) : null}
          </section>

          <section className="form-card section-stack" aria-label={copy.attender}>
            <h2 className="type-label-strong">{copy.attender}</h2>
            <fieldset disabled={saving} className="form-grid">
              <InputField
                label={copy.attenderName}
                value={form.attenderName}
                onChange={set('attenderName')}
              />
              <InputField
                label={copy.relation}
                value={form.attenderRelation}
                onChange={set('attenderRelation')}
              />
              <InputField
                label={copy.phone}
                inputMode="tel"
                value={form.attenderPhone}
                onChange={set('attenderPhone')}
              />
              <InputField
                label={copy.address}
                value={form.attenderAddress}
                onChange={set('attenderAddress')}
              />
            </fieldset>
          </section>
        </div>

        {canAllot ? (
          <section className="form-card section-stack" aria-label={copy.bed}>
            <h2 className="type-label-strong">{copy.bed}</h2>
            <BedPicker
              gender={patient ? (patient.gender ?? null) : undefined}
              value={bedId}
              onChange={setBedId}
              reloadKey={reloadKey}
            />
          </section>
        ) : null}

        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="settings-actions">
          {canAllot ? (
            <Button type="submit" disabled={saving} className="touch-target">
              {saving ? copy.saving : copy.confirm}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            className="touch-target"
            onClick={() => void save(false)}
          >
            {copy.withoutBed}
          </Button>
        </div>
      </form>
    </div>
  );
}
