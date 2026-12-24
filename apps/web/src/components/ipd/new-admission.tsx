'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AdmissionFields, AttenderFields, EMPTY_DETAILS } from '@/components/ipd/admission-fields';
import { BedPicker, rateText, type ChosenBed } from '@/components/ipd/bed-picker';
import {
  depositBody,
  DepositFields,
  NO_DEPOSIT,
  useDepositOptions,
  type DepositBody,
} from '@/components/ipd/deposit-fields';
import { useRoomRates } from '@/components/ipd/room-rates';
import { IpdCard, KeyValues } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { formatPaise, parseRupeesToPaise } from '@/config/money';
import { PageHeader } from '@/components/ui/page-header';
import { SearchBox } from '@/components/ui/search-box';
import { staffCopy } from '@/config/staff-copy';
import { hospitalLocalToIso } from '@/lib/format-datetime';
import { ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { IpdDoctor } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { newIdempotencyKey } from '@/lib/opd/client';
import { ABORTED_CODE, buildListPath, patientsApi } from '@/lib/patients/client';
import { ageDisplay, genderLabel } from '@/lib/patients/format';
import type { PatientListItem, PatientListResponse } from '@/lib/patients/types';

/** How many matches the patient search shows, and how long it waits after typing (milliseconds). */
const SEARCH_LIMIT = 8;
const SEARCH_DELAY_MS = 250;

const EMPTY = { ...EMPTY_DETAILS, admittedAt: '' };

/** Admit a patient: find them, fill in the details and the attender, then choose a bed or wait for one. */
export function NewAdmissionScreen({
  doctors,
  canAllot,
  canRegister,
  canCollect = false,
  canReadAdmissions = true,
  canReadBoard = true,
}: {
  doctors: IpdDoctor[];
  /** ipd.beds.allot: without it the patient can only be put on the waiting list. */
  canAllot: boolean;
  canRegister: boolean;
  /** ipd.deposits.collect */
  canCollect?: boolean;
  /** ipd.admissions.read and ipd.board.read: without them there is nowhere to link back to. */
  canReadAdmissions?: boolean;
  canReadBoard?: boolean;
}) {
  const copy = staffCopy.ipd.admit;
  const router = useRouter();
  const [patient, setPatient] = useState<PatientListItem | null>(null);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<PatientListItem[] | null>(null);
  const [searchError, setSearchError] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [bedId, setBedId] = useState('');
  const [chosen, setChosen] = useState<ChosenBed | null>(null);
  const roomRates = useRoomRates();
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  // one key for one admission: a double click or a retry cannot admit twice
  const key = useRef(newIdempotencyKey());
  const half = useRef(false);
  const typedFor = useRef<string | null>(null);
  const deposits = useDepositOptions(canCollect);
  const [deposit, setDeposit] = useState(NO_DEPOSIT);
  const depositKey = useRef(newIdempotencyKey());
  /** Set when the patient was admitted but the deposit was refused: never admit a second time. */
  const [unpaid, setUnpaid] = useState<{
    id: string;
    body: DepositBody;
    reason: string;
    /** No clear answer came back: the deposit may be saved. */
    unsure?: boolean;
  } | null>(null);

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

  const patch = (next: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...next }));

  function choose(next: PatientListItem | null) {
    // what was typed for one patient never goes to another
    if (next && typedFor.current && typedFor.current !== next.id) {
      setForm(EMPTY);
      setDeposit(NO_DEPOSIT);
      half.current = false;
    }
    if (next) typedFor.current = next.id;
    setPatient(next);
    setBedId('');
    setError(null);
    key.current = newIdempotencyKey();
    depositKey.current = newIdempotencyKey();
  }

  /** The deposit of an admission that exists now; it opens the patient file when it is saved. */
  async function takeDeposit(admissionId: string, body: DepositBody) {
    const paid = await ipdSend('POST', `admissions/${admissionId}/deposits`, {
      ...body,
      idempotencyKey: depositKey.current,
    });
    if (paid.ok) {
      router.push(`/app/ipd/admissions/${admissionId}`);
      return;
    }
    busy.current = false;
    setSaving(false);
    // no reply, a failure on the way back, or "this key was used": the deposit may be saved
    const used = paid.reason === 'REQUEST_KEY_REUSED';
    const unclear = used || paid.status === 0 || paid.status >= 500;
    setUnpaid((before) => ({
      id: admissionId,
      body,
      reason: used ? '' : ipdErrorMessage(paid),
      // once in doubt, no later refusal can say that the first try was not saved
      unsure: unclear || before?.unsure === true,
    }));
  }

  async function retryDeposit() {
    if (busy.current || !unpaid || !deposits.options) return;
    const body = depositBody(deposit, deposits.options);
    if (typeof body === 'string' || body === null) {
      setUnpaid({ ...unpaid, reason: body ?? staffCopy.ipd.money.needAmount });
      return;
    }
    busy.current = true;
    setSaving(true);
    await takeDeposit(unpaid.id, body);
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
    // the deposit is checked before anyone is admitted
    const paying = canCollect && deposits.options ? depositBody(deposit, deposits.options) : null;
    if (typeof paying === 'string') {
      setError(paying);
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
      idempotencyKey: key.current,
      ...(withBed ? { bedId } : {}),
      ...(when ? { admittedAt: when } : {}),
    });
    if (result.ok) {
      // stays busy: the page is left
      if (paying) await takeDeposit(result.data.id, paying);
      else router.push(`/app/ipd/admissions/${result.data.id}`);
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
    [ageDisplay(p), genderLabel(p.gender), p.phone, p.uhid].filter(Boolean).join(' · ');
  const doctor = doctors.find((d) => d.id === form.consultantId);
  const depositPaise = canCollect ? parseRupeesToPaise(deposit.amount) : null;

  if (unpaid) {
    return (
      <div className="section-stack">
        <PageHeader title={copy.title} />
        <Alert tone="warning">
          {unpaid.unsure
            ? copy.depositUnknown
            : fill(copy.depositFailed, { reason: unpaid.reason })}
        </Alert>
        {/* why the last press did nothing, when the line above does not say */}
        {unpaid.unsure && unpaid.reason ? <Alert tone="danger">{unpaid.reason}</Alert> : null}
        {deposits.options ? (
          <IpdCard title={fill(copy.depositTitle, { n: canAllot ? '5' : '4' })}>
            <DepositFields
              options={deposits.options}
              draft={deposit}
              onChange={setDeposit}
              disabled={saving}
            />
          </IpdCard>
        ) : null}
        <div className="form-actions form-actions-end">
          <Link
            href={`/app/ipd/admissions/${unpaid.id}`}
            className={buttonVariants({ variant: 'outline' })}
          >
            {copy.openFile}
          </Link>
          <Button
            type="button"
            disabled={saving}
            className="touch-target"
            onClick={() => void retryDeposit()}
          >
            {saving ? copy.saving : copy.depositRetry}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="section-stack">
      <PageHeader
        title={copy.title}
        breadcrumbs={[
          {
            label: staffCopy.ipd.admissions.title,
            href: canReadAdmissions ? '/app/ipd/admissions' : undefined,
          },
          { label: copy.crumbNew },
        ]}
        actions={
          canReadBoard || canReadAdmissions ? (
            <Link href="/app/ipd" className={buttonVariants({ variant: 'outline' })}>
              {copy.cancel}
            </Link>
          ) : null
        }
      />

      <div className="ipd-with-column">
        <div className="ipd-side">
          <IpdCard title={copy.patientTitle}>
            {patient ? (
              <div className="ipd-bed ipd-picked">
                <strong className="type-label-strong">{patient.name}</strong>
                <span className="type-small text-muted-foreground">{patientLine(patient)}</span>
                <Button type="button" size="sm" variant="outline" onClick={() => choose(null)}>
                  {copy.change}
                </Button>
              </div>
            ) : (
              <>
                <div className="kit-toolbar">
                  <SearchBox
                    label={copy.search}
                    placeholder={copy.search}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {canRegister ? (
                    <Link
                      href="/app/patients/new"
                      className={buttonVariants({ variant: 'outline' })}
                    >
                      {copy.register}
                    </Link>
                  ) : null}
                </div>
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
              </>
            )}
          </IpdCard>

          <form className="ipd-side" noValidate onSubmit={submit}>
            <IpdCard title={copy.detailsTitle}>
              <AdmissionFields value={form} onChange={patch} disabled={saving} doctors={doctors}>
                <InputField
                  label={copy.admittedAt}
                  type="datetime-local"
                  value={form.admittedAt}
                  onChange={(e) => {
                    // a date without its time gives an empty value: never read that as "now"
                    half.current = e.target.validity.badInput;
                    patch({ admittedAt: e.target.value });
                  }}
                />
              </AdmissionFields>
            </IpdCard>

            <IpdCard title={copy.attenderTitle}>
              <div className="ipd-narrow-fields">
                <AttenderFields value={form} onChange={patch} disabled={saving} />
              </div>
            </IpdCard>

            {canAllot ? (
              <IpdCard title={copy.bedTitle} hint={copy.bedHint}>
                <BedPicker
                  gender={patient ? (patient.gender ?? null) : undefined}
                  value={bedId}
                  onChange={setBedId}
                  onChosen={setChosen}
                  reloadKey={reloadKey}
                  rates={roomRates.byCategory}
                />
                {roomRates.failed ? (
                  <p className="type-small text-muted-foreground">
                    {staffCopy.ipd.picker.ratesFailed}
                  </p>
                ) : null}
                {roomRates.byCategory ? (
                  <p className="type-small text-muted-foreground">
                    {staffCopy.ipd.picker.ratesToday}
                  </p>
                ) : null}
              </IpdCard>
            ) : roomRates.items.length > 0 || roomRates.failed ? (
              // someone who admits but gives no bed still explains the rooms to the family
              <IpdCard title={staffCopy.ipd.picker.ratesTitle}>
                {roomRates.failed ? (
                  <p className="type-small text-muted-foreground">
                    {staffCopy.ipd.picker.ratesFailed}
                  </p>
                ) : (
                  <KeyValues rows={roomRates.items.map((r) => [r.name, rateText(r.ratePaise)])} />
                )}
              </IpdCard>
            ) : null}

            {canCollect && deposits.options ? (
              <IpdCard
                title={fill(copy.depositTitle, { n: canAllot ? '5' : '4' })}
                hint={copy.depositHint}
              >
                <DepositFields
                  options={deposits.options}
                  draft={deposit}
                  onChange={setDeposit}
                  disabled={saving}
                />
              </IpdCard>
            ) : null}
            {canCollect && deposits.failed ? (
              <Alert tone="warning">{staffCopy.ipd.deposit.optionsFailed}</Alert>
            ) : null}

            {error ? <Alert tone="danger">{error}</Alert> : null}
            <div className="form-actions form-actions-end">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                className="touch-target"
                onClick={() => void save(false)}
              >
                {copy.withoutBed}
              </Button>
              {canAllot ? (
                <Button type="submit" disabled={saving} className="touch-target">
                  {saving ? copy.saving : copy.confirm}
                </Button>
              ) : null}
            </div>
          </form>
        </div>

        <div className="ipd-side">
          <IpdCard title={copy.summaryTitle}>
            <KeyValues
              rows={[
                [copy.ipNumber, copy.ipPending],
                [copy.summaryPatient, patient?.name ?? copy.notChosen],
                [copy.summarySource, staffCopy.ipd.sources[form.source]],
                [copy.summaryConsultant, doctor?.name ?? copy.notChosen],
                // someone who cannot give a bed is not asked for a room
                ...(canAllot
                  ? [
                      [
                        copy.summaryRoom,
                        chosen && bedId ? `${chosen.category}, ${chosen.bed}` : copy.notChosen,
                      ] as [string, string],
                      // no row at all while the rates are not known: "no rate" would be untrue
                      ...(roomRates.byCategory
                        ? [
                            [
                              copy.summaryRate,
                              chosen && bedId ? rateText(chosen.ratePaise) : copy.notChosen,
                            ] as [string, string],
                          ]
                        : []),
                    ]
                  : []),
                ...(depositPaise
                  ? [[copy.summaryDeposit, formatPaise(depositPaise)] as [string, string]]
                  : []),
                [copy.billing, form.insured ? copy.insurance : copy.selfPay],
              ]}
            />
            <p className="type-small text-muted-foreground">{copy.ipNote}</p>
          </IpdCard>
          <IpdCard title={copy.printsTitle}>
            <p className="type-small">
              {depositPaise ? `${copy.printsText} ${copy.printsDeposit}` : copy.printsText}
            </p>
          </IpdCard>
        </div>
      </div>
    </div>
  );
}
