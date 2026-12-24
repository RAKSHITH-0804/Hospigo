import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PatientOverview } from '@/components/patients/patient-overview';
import { PatientRecord } from '@/components/patients/patient-record';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import type {
  OverviewBill,
  OverviewVisit,
  PatientOverviewData,
  PatientOverviewState,
} from '@/lib/opd/types';
import type { FormConfigField, PatientDetail } from '@/lib/patients/types';

jest.mock('next/link', () => {
  return function Link({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});

const o = staffCopy.patients.record.overview;

const field = (code: string, label: string, section = 'OTHER'): FormConfigField => ({
  code,
  label,
  dataType: 'TEXT',
  required: false,
  sortOrder: 1,
  section,
});

const formFields: FormConfigField[] = [
  field('title', 'Title', 'PERSONAL'),
  field('relation_type', 'Relation', 'RELATIVE'),
  field('relative_name', 'Relative name', 'RELATIVE'),
  field('category', 'Category'),
  field('staff_number', 'Staff number'),
  field('consultant', 'Consultant'),
  field('referred_by', 'Referred by'),
  field('organisation', 'Organisation'),
];

const patient: PatientDetail = {
  id: 'p1',
  uhid: '2627/00416',
  name: 'Vasanthi Bhat',
  gender: 'F',
  dateOfBirth: '1968-03-14',
  ageYears: 58,
  age: { years: 58, months: 8, days: 26 },
  dobIsEstimated: false,
  phone: '+919845778899',
  email: null,
  addressStreet: '12, 3rd Cross, Vidyanagar',
  addressCross: null,
  addressArea: 'Near Navanagar bus stop',
  addressCity: 'Hubballi',
  addressState: 'Karnataka',
  addressPincode: '580021',
  registeredBranchId: 'b1',
  createdByName: 'Anitha Gowda',
  createdAt: '2026-12-09T08:00:00.000Z',
  isActive: true,
  customFieldValues: [
    { code: 'title', optionId: 'o1', optionLabel: 'Mrs.' },
    { code: 'relation_type', optionId: 'o2', optionLabel: 'W/o' },
    { code: 'relative_name', valueText: 'Ramesh Bhat' },
    { code: 'category', optionId: 'o3', optionLabel: 'General' },
    { code: 'referred_by', valueText: 'Dr. Prakash Deshpande' },
  ],
};

const visit = (over: Partial<OverviewVisit> = {}): OverviewVisit => ({
  id: 'v1',
  visitDate: '2026-12-10',
  createdAt: '2026-12-10T07:11:00.000Z',
  status: 'WAITING',
  visitType: 'NEW',
  token: { label: 'T1' },
  doctor: { name: 'Dr. Vinayak Hegde', department: 'General Medicine' },
  receptionSymptoms: 'Fever and body ache since yesterday',
  ...over,
});

const bill = (over: Partial<OverviewBill> = {}): OverviewBill => ({
  id: 'b1',
  visitId: 'v1',
  billNumber: 'B/00112',
  billType: 'CONSULTATION',
  billDate: '2026-12-10T07:11:00.000Z',
  totalPaise: 50_000,
  paidPaise: 50_000,
  refundedPaise: 0,
  receiptNumbers: ['OPD/2026-27/00112'],
  modes: ['Cash'],
  ...over,
});

const receptionData: PatientOverviewData = {
  registeredBranchName: 'Hubballi Main',
  visits: {
    total: 5,
    items: [
      visit({ feePaise: 50_000 }),
      visit({
        id: 'v2',
        visitDate: '2026-10-14',
        status: 'COMPLETED',
        token: { label: 'T12' },
        doctor: { name: 'Dr. Suresh Naik', department: 'Orthopaedics' },
        receptionSymptoms: 'Knee pain',
        feePaise: 70_000,
      }),
    ],
  },
  bills: {
    total: 4,
    netPaidPaise: 120_000,
    items: [
      bill(),
      bill({ id: 'b2', receiptNumbers: ['OPD/2026-27/00041'], modes: ['UPI'], paidPaise: 70_000 }),
    ],
  },
  followUp: { until: '2026-12-24', days: 14, doctorName: 'Dr. Vinayak Hegde' },
  samePhone: [{ id: 'p7', uhid: '2627/00380', name: 'Ramesh Bhat', gender: 'M', ageYears: 62 }],
};

function show(data: PatientOverviewData | null, state?: PatientOverviewState, p = patient) {
  render(
    <PatientOverview
      patient={p}
      formFields={formFields}
      overview={state ?? (data ? { status: 'ok', data } : { status: 'none' })}
    />,
  );
}

const card = (title: string) => screen.queryByRole('region', { name: title });

describe('the Overview tab (reception)', () => {
  it('fills the three-column grid: Demographics, Contact, Address, Latest visit, Recent bills, Registration, Recent visits, Same phone number', () => {
    show(receptionData);
    for (const title of [
      staffCopy.patients.record.sectionDemographics,
      staffCopy.patients.record.sectionContact,
      staffCopy.patients.record.sectionAddress,
      o.sectionLatestVisit,
      o.sectionRecentBills,
      o.sectionRegistration,
      o.sectionRecentVisits,
      o.sectionSamePhone,
    ]) {
      expect(card(title)).toBeTruthy();
    }
    const demographics = within(card(staffCopy.patients.record.sectionDemographics)!);
    expect(demographics.getByText('Mrs. Vasanthi Bhat')).toBeTruthy();
    expect(demographics.getByText('14 Mar 1968')).toBeTruthy();
    expect(demographics.getByText('58 y 8 m')).toBeTruthy();
    expect(demographics.getByText('W/o Ramesh Bhat')).toBeTruthy();
    const registration = within(card(o.sectionRegistration)!);
    expect(registration.getByText('Anitha Gowda')).toBeTruthy();
    expect(registration.getByText('Hubballi Main')).toBeTruthy();
    expect(registration.getByText('Dr. Prakash Deshpande')).toBeTruthy();
    expect(registration.getByText('09 Dec 2026')).toBeTruthy();
  });

  it('Latest visit: date and time, token, doctor, status, the free follow-up note and ONLY the symptoms line', () => {
    show(receptionData);
    const latest = within(card(o.sectionLatestVisit)!);
    expect(latest.getByText('T1')).toBeTruthy();
    expect(latest.getByText('Dr. Vinayak Hegde')).toBeTruthy();
    expect(latest.getByText(staffCopy.opd.clinical.visitStatus.WAITING)).toBeTruthy();
    expect(latest.getByTestId('overview-follow-up').textContent).toBe(
      'Free follow-up with Dr. Vinayak Hegde until 24 Dec 2026 (hospital setting: 14 days).',
    );
    expect(latest.getByTestId('overview-symptoms').textContent).toContain(
      'Fever and body ache since yesterday',
    );
    // privacy: reception never gets a diagnosis or notes, and the screen has no place for them
    expect(screen.queryByTestId('overview-diagnosis')).toBeNull();
    expect(document.body.textContent).not.toMatch(/diagnosis/i);
  });

  it('the free follow-up note appears only while the window is open', () => {
    show({ ...receptionData, followUp: null });
    expect(screen.queryByTestId('overview-follow-up')).toBeNull();
  });

  it('Recent bills: receipt and mode, the amount, the total paid; View all bills only when there are more', () => {
    show(receptionData);
    const bills = within(card(o.sectionRecentBills)!);
    expect(bills.getByText('OPD/2026-27/00112 · Cash')).toBeTruthy();
    expect(bills.getByText('OPD/2026-27/00041 · UPI')).toBeTruthy();
    expect(bills.getByText('₹1,200.00')).toBeTruthy();
    expect(bills.getByRole('button', { name: o.viewAllBills })).toBeTruthy();
    cleanupAndShow({ ...receptionData, bills: { ...receptionData.bills!, total: 2 } });
    expect(
      within(card(o.sectionRecentBills)!).queryByRole('button', { name: o.viewAllBills }),
    ).toBeNull();
  });

  it('Recent visits: the table with date, doctor and department, token, status and fee; View all visits', () => {
    show(receptionData);
    const table = within(card(o.sectionRecentVisits)!).getByRole('table', { name: o.tableAria });
    expect(within(table).getByText('Dr. Suresh Naik, Orthopaedics')).toBeTruthy();
    expect(within(table).getByText('T12')).toBeTruthy();
    expect(within(table).getByText('₹700.00')).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: o.fee })).toBeTruthy();
    expect(card(o.sectionRecentVisits)!.className).toContain('overview-card-wide');
    expect(screen.getByRole('button', { name: o.viewAllVisits })).toBeTruthy();
  });

  it('Same phone number: the other patients, as links to their records', () => {
    show(receptionData);
    const same = within(card(o.sectionSamePhone)!);
    expect(same.getByRole('link', { name: 'Ramesh Bhat' }).getAttribute('href')).toBe(
      '/app/patients/p7',
    );
    expect(same.getByText(/2627\/00380 · Male · 62 y/)).toBeTruthy();
    cleanupAndShow({ ...receptionData, samePhone: [] });
    expect(card(o.sectionSamePhone)).toBeNull();
  });

  it('Address: Cross only when the patient has a value', () => {
    show(receptionData);
    expect(screen.queryByText(staffCopy.patients.form.addressCross)).toBeNull();
    cleanupAndShow(receptionData, undefined, { ...patient, addressCross: '3rd Cross' });
    expect(screen.getByText(staffCopy.patients.form.addressCross)).toBeTruthy();
    expect(screen.getByText('3rd Cross')).toBeTruthy();
  });

  it('only the fields the hospital has are shown; a field it has but the patient left empty shows a dash', () => {
    cleanupAndShow(receptionData, undefined, {
      ...patient,
      customFieldValues: patient.customFieldValues!.filter((v) => v.code !== 'referred_by'),
    });
    const contact = within(card(staffCopy.patients.record.sectionContact)!);
    expect(contact.getByText(o.category)).toBeTruthy();
    expect(contact.getByText(o.staffNumber)).toBeTruthy();
    // Referred by exists on the form but has no value
    const registration = card(o.sectionRegistration)!;
    expect(within(registration).getByText(o.referredBy).nextElementSibling?.textContent).toBe('—');
    // a hospital without the Staff number field has no such row
    render(
      <PatientOverview
        patient={patient}
        formFields={formFields.filter((f) => f.code !== 'staff_number')}
        overview={{ status: 'ok', data: receptionData }}
      />,
    );
    expect(screen.getAllByText(o.staffNumber)).toHaveLength(1);
  });
});

describe('the Overview tab: what the role may not see is hidden', () => {
  it('shows inpatient deposits and refunds only when the API sends them', () => {
    show(receptionData);
    expect(card(o.ipdDeposits)).toBeNull();
    cleanup();
    show({ ...receptionData, ipdDeposits: { depositPaise: 500_000, refundedPaise: 0 } });
    expect(card(o.ipdDeposits)!.textContent).toContain(formatPaise(500_000));
    expect(card(o.ipdDeposits)!.textContent).not.toContain(o.ipdRefunds);
    cleanup();
    show({ ...receptionData, ipdDeposits: { depositPaise: 500_000, refundedPaise: 20_000 } });
    expect(card(o.ipdDeposits)!.textContent).toContain(`${o.ipdRefunds}${formatPaise(20_000)}`);
  });

  it('a doctor: the diagnosis (clinical permission), no fee column and no bills card, no money anywhere', () => {
    const doctorData: PatientOverviewData = {
      ...receptionData,
      bills: null,
      visits: {
        total: 1,
        items: [visit({ status: 'COMPLETED', diagnosis: 'Viral fever' })],
      },
    };
    show(doctorData);
    expect(screen.getByTestId('overview-diagnosis').textContent).toContain('Viral fever');
    expect(screen.getByTestId('overview-symptoms')).toBeTruthy();
    expect(card(o.sectionRecentBills)).toBeNull();
    expect(screen.queryByRole('columnheader', { name: o.fee })).toBeNull();
    expect(document.body.textContent).not.toContain('₹');
  });

  it('no permission to read visits: the visit cards and the follow-up note are gone, the person cards stay', () => {
    show({ ...receptionData, visits: null, bills: null, followUp: null });
    expect(card(o.sectionLatestVisit)).toBeNull();
    expect(card(o.sectionRecentVisits)).toBeNull();
    expect(card(o.sectionRecentBills)).toBeNull();
    expect(screen.queryByTestId('overview-follow-up')).toBeNull();
    expect(card(staffCopy.patients.record.sectionDemographics)).toBeTruthy();
    expect(card(o.sectionRegistration)).toBeTruthy();
  });

  it('no summary at all (no answer): only the person cards, and a failed summary says so without hiding them', () => {
    show(null);
    expect(card(o.sectionLatestVisit)).toBeNull();
    expect(card(staffCopy.patients.record.sectionAddress)).toBeTruthy();
    cleanupAndShow(null, { status: 'error', message: 'The summary could not be loaded.' });
    expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
    expect(card(staffCopy.patients.record.sectionAddress)).toBeTruthy();
  });

  it('a patient with no visit yet: a short line instead of an empty block, and no visits table', () => {
    show({
      ...receptionData,
      visits: { total: 0, items: [] },
      bills: { total: 0, netPaidPaise: 0, items: [] },
      followUp: null,
    });
    expect(within(card(o.sectionLatestVisit)!).getByText(o.noVisits)).toBeTruthy();
    expect(within(card(o.sectionRecentBills)!).getByText(o.noBills)).toBeTruthy();
    expect(card(o.sectionRecentVisits)).toBeNull();
  });
});

describe('View all visits / View all bills', () => {
  it('switch to that tab of the same page (no navigation)', () => {
    render(
      <PatientRecord
        patient={patient}
        formFields={formFields}
        overview={{ status: 'ok', data: receptionData }}
        canWrite={false}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: o.viewAllBills }));
    expect(
      screen
        .getByRole('tab', { name: staffCopy.patients.record.tabBills })
        .getAttribute('aria-selected'),
    ).toBe('true');
    expect(screen.queryByTestId('patient-overview')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: staffCopy.patients.record.tabOverview }));
    fireEvent.click(screen.getByRole('button', { name: o.viewAllVisits }));
    expect(
      screen
        .getByRole('tab', { name: staffCopy.patients.record.tabVisits })
        .getAttribute('aria-selected'),
    ).toBe('true');
  });
});

function cleanupAndShow(
  data: PatientOverviewData | null,
  state?: PatientOverviewState,
  p: PatientDetail = patient,
) {
  document.body.innerHTML = '';
  show(data, state, p);
}
