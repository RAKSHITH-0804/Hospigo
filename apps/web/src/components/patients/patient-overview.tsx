import Link from 'next/link';
import type { ReactNode } from 'react';
import { CLINICAL_STATUS_VARIANT } from '@/components/opd/visit-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import { tokenText } from '@/lib/opd/token-label';
import type { OverviewVisit, PatientOverviewState } from '@/lib/opd/types';
import {
  customText,
  hasFormField,
  OVERVIEW_FIELD,
  OVERVIEW_KNOWN_IDS,
  overviewFieldId,
} from '@/lib/patients/overview';
import {
  ageDisplay,
  EMPTY_VALUE,
  formatDateOnly,
  formatPhoneDisplay,
  formatRegisteredOn,
  genderLabel,
  textOrEmpty,
} from '@/lib/patients/format';
import { relativeLine } from '@/lib/patients/relative';
import type { CustomFieldValue, FormConfigField, PatientDetail } from '@/lib/patients/types';
import { RECORD_TAB_BILLS, RECORD_TAB_VISITS, ViewAllTabLink } from './record-tabs';
import { TableFit } from '@/components/ui/table-fit';

const copy = staffCopy.patients;
const o = copy.record.overview;
const statusCopy = staffCopy.opd.clinical.visitStatus;

function Card({
  title,
  children,
  wide,
  testId,
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
  testId?: string;
}) {
  return (
    <section
      className={wide ? 'overview-card overview-card-wide' : 'overview-card'}
      aria-label={title}
      data-testid={testId}
    >
      <h2 className="overview-card-title">{title}</h2>
      {children}
    </section>
  );
}

function Facts({ children }: { children: ReactNode }) {
  return <dl className="overview-facts">{children}</dl>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="overview-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function customDisplay(value: CustomFieldValue): string {
  if (value.optionLabel) {
    return value.optionLabel;
  }
  if (value.valueText) {
    return value.valueText;
  }
  if (value.valueNumber !== null && value.valueNumber !== undefined) {
    return String(value.valueNumber);
  }
  if (value.valueDate) {
    return formatDateOnly(value.valueDate);
  }
  return EMPTY_VALUE;
}

/** Age for the Demographics card: "58 y 8 m", or "About 58" when the date of birth is only an estimate. */
function ageCardText(patient: PatientDetail): string {
  const a = patient.age;
  if (patient.ageYears === null || patient.ageYears === undefined) {
    return EMPTY_VALUE;
  }
  if (patient.dobIsEstimated || !patient.dateOfBirth || !a) {
    const plain = ageDisplay({ ...patient, dobIsEstimated: false });
    return patient.dobIsEstimated ? copy.record.ageApproximateShort.replace('{age}', plain) : plain;
  }
  return o.ageYearsMonths.replace('{years}', String(a.years)).replace('{months}', String(a.months));
}

function VisitFacts({ visit }: { visit: OverviewVisit }) {
  return (
    <Facts>
      <Fact label={o.visitDate}>{formatDateTime(visit.createdAt)}</Fact>
      <Fact label={o.token}>
        {visit.token ? tokenText(visit.token.label, visit.status) : EMPTY_VALUE}
      </Fact>
      <Fact label={o.doctor}>{visit.doctor.name}</Fact>
      <Fact label={o.status}>
        <Badge variant={CLINICAL_STATUS_VARIANT[visit.status]}>{statusCopy[visit.status]}</Badge>
      </Fact>
    </Facts>
  );
}

/**
 * The Overview tab of the patient page: cards side by side on a wide screen and stacked on a narrow one. The summary
 * (`overview`) comes from ONE API call that already leaves out what the caller may not see, and this component hides
 * a card whose data is missing: no visits (opd.visits.read) hides the visit cards, no bills (opd.billing.read) hides
 * the bills card, the fee column and the follow-up note need the visits. Reception only ever gets the symptoms line;
 * the diagnosis is shown only when the API sent it (opd.notes.read).
 */
export function PatientOverview({
  patient,
  formFields,
  overview,
}: {
  patient: PatientDetail;
  formFields: readonly FormConfigField[];
  overview: PatientOverviewState;
}) {
  const values = patient.customFieldValues ?? [];
  const data = overview.status === 'ok' ? overview.data : null;
  const has = (id: string) => hasFormField(formFields, id);
  const text = (id: string) => textOrEmpty(customText(values, id));
  const title = customText(values, OVERVIEW_FIELD.title);
  const fullName = title ? `${title} ${patient.name}` : patient.name;
  const kin = relativeLine(values, formFields);
  const otherCustom = values.filter((v) => !OVERVIEW_KNOWN_IDS.has(overviewFieldId(v.code)));
  const labels: Record<string, string> = {};
  for (const f of formFields) {
    if (f.code) {
      labels[f.code] = f.label;
    }
  }
  const cross = patient.addressCross?.trim();

  const visits = data?.visits ?? null;
  const latest = visits?.items[0] ?? null;
  const bills = data?.bills ?? null;
  const ipd = data?.ipdDeposits ?? null;
  const showFee = visits?.items.some((v) => v.feePaise !== undefined) ?? false;
  const showDiagnosis = Boolean(latest && latest.diagnosis);

  return (
    <div className="overview-wrap">
      <div className="overview-grid" data-testid="patient-overview">
        {overview.status === 'error' ? (
          <div className="overview-card-wide">
            <Alert tone="danger">{overview.message || o.loadError}</Alert>
          </div>
        ) : null}

        <Card title={copy.record.sectionDemographics} wide>
          <Facts>
            <Fact label={copy.form.uhidReadOnly}>{patient.uhid}</Fact>
            <Fact label={o.fullName}>{fullName}</Fact>
            <Fact label={copy.form.gender}>{genderLabel(patient.gender)}</Fact>
            {patient.dobIsEstimated || !patient.dateOfBirth ? null : (
              <Fact label={copy.form.dateOfBirth}>{formatDateOnly(patient.dateOfBirth)}</Fact>
            )}
            <Fact label={copy.form.age}>{ageCardText(patient)}</Fact>
            {kin ? <Fact label={o.nextOfKin}>{kin}</Fact> : null}
          </Facts>
        </Card>

        <Card title={copy.record.sectionContact}>
          <Facts>
            <Fact label={copy.form.phone}>{formatPhoneDisplay(patient.phone)}</Fact>
            <Fact label={copy.form.email}>{textOrEmpty(patient.email)}</Fact>
            {has(OVERVIEW_FIELD.category) ? (
              <Fact label={o.category}>{text('category')}</Fact>
            ) : null}
            {has(OVERVIEW_FIELD.staffNumber) ? (
              <Fact label={o.staffNumber}>{text('staff_number')}</Fact>
            ) : null}
          </Facts>
        </Card>

        <Card title={copy.record.sectionAddress}>
          <Facts>
            <Fact label={copy.form.addressStreet}>{textOrEmpty(patient.addressStreet)}</Fact>
            <Fact label={copy.form.addressArea}>{textOrEmpty(patient.addressArea)}</Fact>
            {cross ? <Fact label={copy.form.addressCross}>{cross}</Fact> : null}
            <Fact label={copy.form.addressCity}>{textOrEmpty(patient.addressCity)}</Fact>
            <Fact label={copy.form.addressState}>{textOrEmpty(patient.addressState)}</Fact>
            <Fact label={copy.form.addressPincode}>{textOrEmpty(patient.addressPincode)}</Fact>
          </Facts>
        </Card>

        {visits ? (
          <Card title={o.sectionLatestVisit} testId="overview-latest-visit">
            {latest ? (
              <>
                <VisitFacts visit={latest} />
                {data?.followUp ? (
                  <p className="overview-note-green" data-testid="overview-follow-up">
                    {o.followUpFree
                      .replace('{doctor}', data.followUp.doctorName)
                      .replace('{date}', formatDateOnly(data.followUp.until))
                      .replace('{days}', String(data.followUp.days))}
                  </p>
                ) : null}
                {latest.receptionSymptoms?.trim() ? (
                  <p className="overview-line" data-testid="overview-symptoms">
                    <span className="text-muted-foreground">{o.symptoms}: </span>
                    <b>{latest.receptionSymptoms.trim()}</b>
                  </p>
                ) : null}
                {showDiagnosis ? (
                  <p className="overview-line" data-testid="overview-diagnosis">
                    <span className="text-muted-foreground">{o.diagnosis}: </span>
                    <b>{latest.diagnosis}</b>
                  </p>
                ) : null}
              </>
            ) : (
              <p className="type-label text-muted-foreground">{o.noVisits}</p>
            )}
          </Card>
        ) : null}

        {ipd ? (
          <Card title={o.ipdDeposits} testId="overview-ipd-deposits">
            <ul className="overview-list">
              <li className="overview-list-row">
                <span className="text-muted-foreground">{o.ipdDeposits}</span>
                <b className="overview-total">{formatPaise(ipd.depositPaise)}</b>
              </li>
              {ipd.refundedPaise > 0 ? (
                <li className="overview-list-row">
                  <span className="text-muted-foreground">{o.ipdRefunds}</span>
                  <b className="overview-total">{formatPaise(ipd.refundedPaise)}</b>
                </li>
              ) : null}
            </ul>
          </Card>
        ) : null}

        {bills ? (
          <Card title={o.sectionRecentBills} testId="overview-recent-bills">
            {bills.items.length > 0 ? (
              <>
                <ul className="overview-list">
                  {bills.items.map((bill) => (
                    <li key={bill.id} className="overview-list-row">
                      <span>
                        {formatDateOnly(bill.billDate)}
                        <span className="overview-sub">
                          {o.billLine
                            .replace('{receipt}', bill.receiptNumbers.join(', ') || bill.billNumber)
                            .replace('{mode}', bill.modes.join(' + ') || EMPTY_VALUE)}
                        </span>
                      </span>
                      <b>{formatPaise(bill.paidPaise)}</b>
                    </li>
                  ))}
                  <li className="overview-list-row">
                    <span className="text-muted-foreground">{o.totalPaid}</span>
                    <b className="overview-total">{formatPaise(bills.netPaidPaise)}</b>
                  </li>
                </ul>
                {bills.total > bills.items.length ? (
                  <ViewAllTabLink tab={RECORD_TAB_BILLS}>{o.viewAllBills}</ViewAllTabLink>
                ) : null}
              </>
            ) : (
              <p className="type-label text-muted-foreground">{o.noBills}</p>
            )}
          </Card>
        ) : null}

        <Card title={o.sectionRegistration}>
          <Facts>
            <Fact label={o.registeredOn}>{formatRegisteredOn(patient.createdAt)}</Fact>
            {patient.createdByName ? (
              <Fact label={o.registeredBy}>{patient.createdByName}</Fact>
            ) : null}
            {data?.registeredBranchName ? (
              <Fact label={o.branch}>{data.registeredBranchName}</Fact>
            ) : null}
            {has(OVERVIEW_FIELD.consultant) ? (
              <Fact label={o.consultant}>{text('consultant')}</Fact>
            ) : null}
            {has(OVERVIEW_FIELD.referredBy) ? (
              <Fact label={o.referredBy}>{text('referred_by')}</Fact>
            ) : null}
            {has(OVERVIEW_FIELD.organisation) ? (
              <Fact label={o.organisation}>{text('organisation')}</Fact>
            ) : null}
          </Facts>
        </Card>

        {visits && visits.items.length > 0 ? (
          <Card title={o.sectionRecentVisits} wide testId="overview-recent-visits">
            <TableFit className="table-fit">
              <table className="overview-table" aria-label={o.tableAria}>
                <thead>
                  <tr>
                    <th scope="col">{o.visitDate}</th>
                    <th scope="col">{o.doctor}</th>
                    <th scope="col">{o.token}</th>
                    <th scope="col">{o.status}</th>
                    {showFee ? (
                      <th scope="col" className="overview-num">
                        {o.fee}
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {visits.items.map((visit) => (
                    <tr key={visit.id}>
                      <td data-label={o.visitDate}>{formatDateOnly(visit.visitDate)}</td>
                      <td data-label={o.doctor}>
                        {visit.doctor.department
                          ? `${visit.doctor.name}, ${visit.doctor.department}`
                          : visit.doctor.name}
                      </td>
                      <td data-label={o.token}>
                        {visit.token ? tokenText(visit.token.label, visit.status) : EMPTY_VALUE}
                      </td>
                      <td data-label={o.status}>
                        <Badge variant={CLINICAL_STATUS_VARIANT[visit.status]}>
                          {statusCopy[visit.status]}
                        </Badge>
                      </td>
                      {showFee ? (
                        <td className="overview-num" data-label={o.fee}>
                          {visit.feePaise === null || visit.feePaise === undefined
                            ? EMPTY_VALUE
                            : formatPaise(visit.feePaise)}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableFit>
            {visits.total > visits.items.length ? (
              <ViewAllTabLink tab={RECORD_TAB_VISITS}>{o.viewAllVisits}</ViewAllTabLink>
            ) : null}
          </Card>
        ) : null}

        {data && data.samePhone.length > 0 ? (
          <Card title={o.sectionSamePhone} testId="overview-same-phone">
            <ul className="overview-list">
              {data.samePhone.map((other) => (
                <li key={other.id} className="overview-list-row">
                  <span>
                    <Link
                      href={`/app/patients/${encodeURIComponent(other.id)}`}
                      className="font-semibold text-primary underline-offset-4 hover:underline"
                    >
                      {other.name}
                    </Link>
                    <span className="overview-sub">
                      {other.uhid} · {genderLabel(other.gender)}
                      {other.ageYears === null ? '' : ` · ${other.ageYears} ${copy.ageUnits.year}`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="type-small text-muted-foreground">{o.samePhoneHint}</p>
          </Card>
        ) : null}

        {otherCustom.length > 0 ? (
          <Card title={copy.record.sectionCustom}>
            <Facts>
              {otherCustom.map((item) => (
                <Fact key={item.code} label={labels[item.code] ?? item.code}>
                  {customDisplay(item)}
                </Fact>
              ))}
            </Facts>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
